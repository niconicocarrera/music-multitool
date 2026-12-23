# Who pays for the model? (researched 2026-12-22)

How retrieval products let people use and pay for models, and what that means here. Prices are from the linked pages on that date.

## Three patterns

| Pattern | Who does it | How it is paid |
|---|---|---|
| Hosted credits | [Dify](https://dify.ai/pricing.md): 200 free credits, then $59 and $159 a month. [Chatbase](https://www.chatbase.co/pricing): message credits by plan | A subscription to the product, which pays for the model |
| Bring your own key | Dify also takes your own keys. [OpenRouter](https://openrouter.ai/docs/guides/overview/auth/oauth.md) lets an app sign a user in and receive a key with a spending limit. [Hugging Face](https://huggingface.co/docs/inference-providers/pricing) sign-in can bill the user's own account | The user pays the model provider |
| The user's own assistant, over MCP | [Sonolex](https://lhayhurst.github.io/sonolex/), local and open source, on the user's Claude plan | Nothing extra: the assistant they already pay for writes the answer |

OpenRouter adds a 5.5% fee when buying credits ($0.80 minimum) and no markup on models ([FAQ](https://openrouter.ai/docs/faq.md)). Hugging Face adds no markup.

## Decision

1. **Lead with `search_manuals` over MCP.** Hosting it costs no model credit, and it is the simplest thing to run.
2. **Own key or OpenRouter sign-in in the web app**, for people without an assistant that speaks MCP.
3. **A small hosted plan only if people ask for it.** It is the only pattern where the owner carries the model bill.

## What this does not solve

- Search quality matters more, because the passages are all the caller's model gets.
- A hosted search tool still needs a login and a rate limit.
- Manuals are copyrighted. A public library should hold manuals people upload for themselves, or ones with permission, not everybody's in one pool.
- Refusing is partly the caller's model's job. A small local model rambled where a larger one refused.
