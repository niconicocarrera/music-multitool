"""Which model writes the answer, and who pays for it.

A caller can bring a provider, a model name and a key with each request. The key is used for that
one call: it is never stored, cached or logged. Without one, the server's own ANTHROPIC_API_KEY is
used if it is set. A public deployment leaves it unset, so nobody can spend the owner's credit.
"""

import os
from dataclasses import dataclass, field

import anthropic
import httpx

SERVER_MODEL = "claude-sonnet-4-6"
MAX_TOKENS = 1500
TIMEOUT_SECONDS = 60.0
PICK_SECONDS = 20.0  # picking an action has to feel quick, and a search is a fine answer when it is not

# Providers with an OpenAI-compatible chat endpoint. Addresses are fixed here and never taken from
# a request, so a caller cannot point the server at an internal host.
OPENAI_COMPATIBLE = {
    "openrouter": "https://openrouter.ai/api/v1",
    "huggingface": "https://router.huggingface.co/v1",
}

NAMES = {"anthropic": "Anthropic", "openrouter": "OpenRouter", "huggingface": "Hugging Face", "ollama": "Ollama"}


class ModelError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


@dataclass(frozen=True)
class ModelChoice:
    provider: str
    model: str
    api_key: str = field(default="", repr=False)
    owned_by_server: bool = False


def choose(provider: str | None, model: str | None, api_key: str | None) -> ModelChoice:
    if not provider:
        if model or api_key:
            raise ModelError(400, "Name the provider for your model.")
        key = os.environ.get("ANTHROPIC_API_KEY")
        if not key:
            raise ModelError(402, "This server has no model of its own. Choose a provider and send your key.")
        return ModelChoice("anthropic", SERVER_MODEL, key, owned_by_server=True)

    if provider == "ollama":
        if not os.environ.get("OLLAMA_BASE_URL"):
            raise ModelError(400, "Local models are not turned on for this server.")
    elif provider != "anthropic" and provider not in OPENAI_COMPATIBLE:
        raise ModelError(400, "Unknown provider. Use anthropic, openrouter, huggingface or ollama.")
    elif not api_key:
        raise ModelError(400, f"Send your {NAMES[provider]} key in the X-Model-Key header.")
    if not model:
        raise ModelError(400, "Name the model to use.")
    return ModelChoice(provider, model, api_key or "")


def complete(choice: ModelChoice, system: str, user: str, schema: dict | None = None) -> str:
    """With a schema the reply should be one JSON object. Check it either way: not every model keeps to it."""
    if choice.provider == "anthropic":
        text = _anthropic(choice, system, user, schema)
    else:
        text = _openai_compatible(choice, system, user, schema)
    if not text or not text.strip():
        raise ModelError(502, f"{NAMES[choice.provider]} returned an empty answer.")
    return text


def _status_error(provider: str, status: int) -> ModelError:
    name = NAMES[provider]
    # The provider's own message is left out: some of them repeat part of the key.
    if status in (401, 403):
        return ModelError(401, f"{name} rejected the key.")
    if status == 402:
        return ModelError(402, f"The {name} account is out of credit.")
    if status == 429:
        return ModelError(429, f"{name} is rate limiting this key. Try again shortly.")
    if status in (400, 404):
        return ModelError(400, f"{name} did not accept the request. Check the model name.")
    return ModelError(502, f"{name} failed with HTTP {status}.")


def _anthropic(choice: ModelChoice, system: str, user: str, schema: dict | None = None) -> str:
    client = anthropic.Anthropic(api_key=choice.api_key, timeout=TIMEOUT_SECONDS)
    # Current Claude models refuse a temperature, so it is only sent to the others. This version of the
    # library does not know output_config yet, so it goes in as it is.
    extra = {"extra_body": {"output_config": {"format": {"type": "json_schema", "schema": schema}}}} if schema else {}
    if schema:
        client = client.with_options(timeout=PICK_SECONDS, max_retries=0)
    try:
        message = client.messages.create(
            model=choice.model,
            max_tokens=MAX_TOKENS,
            system=system,
            messages=[{"role": "user", "content": user}],
            **extra,
        )
    except anthropic.APIStatusError as error:
        raise _status_error("anthropic", error.status_code) from None
    except anthropic.APIConnectionError:
        raise ModelError(502, "Anthropic could not be reached.") from None
    return "".join(block.text for block in message.content if block.type == "text")


def _openai_compatible(choice: ModelChoice, system: str, user: str, schema: dict | None = None) -> str:
    if choice.provider == "ollama":
        base_url = os.environ["OLLAMA_BASE_URL"].rstrip("/") + "/v1"
    else:
        base_url = OPENAI_COMPATIBLE[choice.provider]
    headers = {"Authorization": f"Bearer {choice.api_key}"} if choice.api_key else {}
    try:
        response = httpx.post(
            f"{base_url}/chat/completions",
            headers=headers,
            timeout=PICK_SECONDS if schema else TIMEOUT_SECONDS,
            json={
                "model": choice.model,
                "max_tokens": MAX_TOKENS,
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                **({"temperature": 0, "response_format": {"type": "json_object"}} if schema else {}),
            },
        )
        response.raise_for_status()
        return response.json()["choices"][0]["message"]["content"]
    except httpx.HTTPStatusError as error:
        raise _status_error(choice.provider, error.response.status_code) from None
    except httpx.RequestError:
        raise ModelError(502, f"{NAMES[choice.provider]} could not be reached.") from None
    except (KeyError, IndexError, TypeError, ValueError):
        raise ModelError(502, f"{NAMES[choice.provider]} sent a reply that could not be read.") from None
