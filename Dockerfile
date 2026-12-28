# One container serves the whole app: FastAPI (Python) answers /api and
# serves the Vite build of the website.

# --- 1. Build the website -----------------------------------------------------
FROM node:20-slim AS web
WORKDIR /app
# Vite bakes VITE_* values into the JavaScript at build time, so they are
# build arguments. Both are public (the anon key is meant for browsers).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
# The Learn page bundles the lesson outline and zh-Hant overlay (and, for the demo, the full manifest).
COPY lessons/outline.json lessons/manifest.json lessons/zh-Hant.json lessons/exam-keys.zh-Hant.json ./lessons/
RUN npm run build

# --- 2. Run the Python server -------------------------------------------------
FROM python:3.12-slim AS app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY server/pyproject.toml server/
COPY server/aura server/aura
RUN pip install ./server
COPY --from=web /app/dist ./dist
RUN python -m aura.static_compress /app/dist
# Optional FashionCLIP catalog (images + embeddings + ONNX encoder).
COPY catalog ./catalog
# AI-generated practice looks for new players.
COPY practice ./practice
# Style School lessons (manifest and images).
COPY lessons ./lessons
ENV AURA_STATIC_DIR=/app/dist AURA_CATALOG_DIR=/app/catalog AURA_PRACTICE_DIR=/app/practice AURA_LESSONS_DIR=/app/lessons PORT=8000
RUN useradd --create-home aura && chown -R aura /app
USER aura
EXPOSE 8000
CMD ["sh", "-c", "uvicorn aura.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
