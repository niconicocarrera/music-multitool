# The page and the backend in one container. Build it from this folder: docker build -t multi .

FROM node:22-slim AS page
WORKDIR /page
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY backend/requirements.lock .
RUN pip install --no-cache-dir --require-hashes -r requirements.lock
RUN useradd --create-home app && chown app /app
USER app
COPY backend/ ./
# Put the search model and the text splitter's word list in the image, so nothing is downloaded while it runs.
ENV FASTEMBED_CACHE_PATH=/app/.models TIKTOKEN_CACHE_DIR=/app/.models/tiktoken
# The build stops if the model is not the file we tested. The word list is checked by tiktoken itself.
RUN python -c "import core.chunker; from core.embeddings import embed; embed('warm up')" \
 && find /app/.models -name model_optimized.onnx -exec sha256sum {} + | grep -q ^51f1bd0addd6e859e42c2c8021a5e5461385bb676a649f4b269aa445449f2431
ENV HF_HUB_OFFLINE=1
COPY --from=page /page/dist ./page
ENV WEB_DIR=/app/page
# Closed by default: without the sign-in settings the server refuses to start. See RUNBOOK.md, "Sign-in".
ENV REQUIRE_LOGIN=true
CMD ["sh", "-c", "exec uvicorn web:app --host 0.0.0.0 --port ${PORT:-8000}"]
