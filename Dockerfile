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
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --create-home app && chown app /app
USER app
COPY backend/ ./
# Put the search model and the text splitter's word list in the image, so nothing is downloaded while it runs.
ENV FASTEMBED_CACHE_PATH=/app/.models TIKTOKEN_CACHE_DIR=/app/.models/tiktoken
RUN python -c "import core.chunker; from core.embeddings import embed; embed('warm up')"
ENV HF_HUB_OFFLINE=1
COPY --from=page /page/dist ./page
ENV WEB_DIR=/app/page
# Closed by default: without the sign-in settings the server refuses to start. See RUNBOOK.md, "Sign-in".
ENV REQUIRE_LOGIN=true
CMD ["sh", "-c", "exec uvicorn web:app --host 0.0.0.0 --port ${PORT:-8000}"]
