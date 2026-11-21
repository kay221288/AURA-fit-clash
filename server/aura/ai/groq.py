"""Groq (OpenAI-compatible) as a last-resort backup behind Gemini."""

from __future__ import annotations

import base64
import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import httpx

from .gemini import GeminiUnavailable, Part, parse_json_text

URL = "https://api.groq.com/openai/v1/chat/completions"


@dataclass
class Groq:
    api_key: str
    model: str = "meta-llama/llama-4-scout-17b-16e-instruct"
    http: httpx.AsyncClient | None = None
    timeout: float = 30.0

    @property
    def enabled(self) -> bool:
        return bool(self.api_key)

    async def generate(self, parts: Sequence[Part], schema: dict[str, Any], temperature: float = 0.0) -> Any:
        content: list[dict[str, Any]] = []
        for part in parts:
            if part.image is not None:
                data = base64.b64encode(part.image).decode()
                content.append({"type": "image_url", "image_url": {"url": f"data:{part.mime};base64,{data}"}})
            else:
                content.append({"type": "text", "text": part.text or ""})
        content.append({"type": "text", "text": "Reply with only a JSON value matching this schema: " + json.dumps(schema)})
        body: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": "user", "content": content}],
            "temperature": temperature,
        }
        if schema.get("type") == "OBJECT":  # json_object mode cannot return arrays
            body["response_format"] = {"type": "json_object"}
        client = self.http or httpx.AsyncClient()
        try:
            response = await client.post(
                URL, headers={"Authorization": f"Bearer {self.api_key}"}, json=body, timeout=self.timeout
            )
        except httpx.HTTPError as exc:
            raise GeminiUnavailable(f"Groq request failed: {type(exc).__name__}") from exc
        finally:
            if self.http is None:
                await client.aclose()
        if response.status_code == 429:
            raise GeminiUnavailable("Groq free-tier limit reached.")
        if response.status_code >= 400:
            raise GeminiUnavailable(f"Groq returned {response.status_code}: {response.text[:200]}")
        try:
            text = response.json()["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise GeminiUnavailable("Groq gave no answer.") from exc
        return parse_json_text(text or "", "Groq")
