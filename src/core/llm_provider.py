# -*- coding: utf-8 -*-
import requests
import json
import threading
from typing import Optional
import google.generativeai as genai
from json_repair import repair_json
from .config import config
from .logger import get_logger
from .exceptions import LLMConnectionError, LLMBlockedError, LLMQuotaError
# Re-exported: callers historically imported compute_cost from this module.
from .pricing import compute_cost  # noqa: F401

log = get_logger("llm")

def parse_llm_json(text: str, fallback: dict = None) -> dict:
    """Parse JSON from LLM output, using json-repair for malformed responses."""
    if not text or len(text.strip()) < 10:
        return fallback or {}

    # Strip markdown code fences if present
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[-1]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        cleaned = cleaned.strip()

    # Try strict parse first
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
        if isinstance(parsed, list) and parsed and isinstance(parsed[0], dict):
            return parsed[0]
    except json.JSONDecodeError:
        pass

    # Use json-repair for malformed JSON
    repaired = repair_json(cleaned, return_objects=True)
    if isinstance(repaired, dict):
        return repaired
    if isinstance(repaired, list) and repaired and isinstance(repaired[0], dict):
        return repaired[0]

    return fallback or {}

class LLMProvider:
    """Abstract LLM provider interface.

    Implementations should focus on safe, auditable usage and be configured
    externally. Concrete connectors (e.g., to a local LLM or API) belong
    outside this scaffold.
    """

    def __init__(self, provider_name: str = None, stream_callback=None):
        self.provider_name = provider_name or config.llm_provider
        # "local" is a friendly alias for the Ollama backend (local or cloud).
        if self.provider_name == "local":
            self.provider_name = "ollama"
        if self.provider_name == "gemini":
            genai.configure(api_key=config.gemini_api_key)

        # Optional token-by-token callback for streaming output to the dashboard.
        # When set, generate() uses the provider's streaming API and calls
        # stream_callback(token: str) for each emitted chunk.
        self.stream_callback = stream_callback

        # Token usage tracking — protected by a lock for thread-safe updates
        # (ScoutAgent runs tools in a ThreadPoolExecutor while streaming callbacks
        # call _update_usage from the same threads).
        self._usage_lock = threading.Lock()
        self.usage = {
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "total_tokens": 0,
            # Cost actually billed, when the provider reports it (OpenRouter).
            "calls": 0,
            "calls_with_cost": 0,
            "reported_cost_usd": 0.0,
        }

    def get_usage(self):
        """Returns a snapshot of the accumulated token usage."""
        with self._usage_lock:
            return dict(self.usage)

    def get_active_model(self) -> str:
        """Returns the model identifier currently in use by this provider."""
        if self.provider_name == "gemini":
            return config.gemini_model
        elif self.provider_name == "claude":
            return config.anthropic_model
        elif self.provider_name == "openai":
            return config.openai_model
        elif self.provider_name == "ollama":
            return config.ollama_model
        return self.provider_name

    def cost_since(self, snapshot: dict) -> Optional[float]:
        """USD spent since a get_usage() snapshot; None if the model's price is unknown.

        Uses the provider-reported (billed) cost when every call in the window
        reported one; otherwise prices the token delta with the live catalogs.
        """
        cur = self.get_usage()
        calls = cur["calls"] - snapshot.get("calls", 0)
        if calls == 0:
            return 0.0
        if cur["calls_with_cost"] - snapshot.get("calls_with_cost", 0) == calls:
            return round(cur["reported_cost_usd"] - snapshot.get("reported_cost_usd", 0.0), 6)
        return compute_cost(
            self.get_active_model(),
            cur["prompt_tokens"] - snapshot.get("prompt_tokens", 0),
            cur["completion_tokens"] - snapshot.get("completion_tokens", 0),
            self.provider_name,
        )["total_cost_usd"]

    def get_cost(self) -> Optional[float]:
        """USD cost of everything this provider instance has generated."""
        return self.cost_since({})

    def _update_usage(self, prompt_tokens: int, completion_tokens: int, cost_usd: Optional[float] = None):
        with self._usage_lock:
            self.usage["prompt_tokens"] += prompt_tokens
            self.usage["completion_tokens"] += completion_tokens
            self.usage["total_tokens"] += (prompt_tokens + completion_tokens)
            self.usage["calls"] += 1
            if cost_usd is not None:
                self.usage["calls_with_cost"] += 1
                self.usage["reported_cost_usd"] += cost_usd

    def generate(self, prompt: str, system_prompt: str = None, temperature: float = None, **kwargs) -> str:
        """Generate a completion with optional per-call temperature override.

        When self.stream_callback is set, the provider's streaming API is used
        and each emitted token is forwarded to the callback. The method still
        returns the full concatenated string so callers are unaffected.

        Retries up to 3 times with exponential backoff (1s, 5s, 15s) on
        transient errors. LLMBlockedError is never retried.
        """
        import time
        _delays = [1, 5, 15]
        last_exc: Exception = None
        for attempt in range(3):
            try:
                if self.stream_callback:
                    # Use streaming implementation — falls back to non-streaming on error
                    return self._generate_streaming(prompt, system_prompt, temperature=temperature, **kwargs)
                if self.provider_name == "ollama":
                    return self._generate_ollama(prompt, system_prompt, temperature=temperature, **kwargs)
                elif self.provider_name == "gemini":
                    return self._generate_gemini(prompt, system_prompt, temperature=temperature, **kwargs)
                elif self.provider_name == "claude":
                    return self._generate_claude(prompt, system_prompt, temperature=temperature, **kwargs)
                elif self.provider_name == "openai":
                    return self._generate_openai(prompt, system_prompt, temperature=temperature, **kwargs)
                else:
                    raise NotImplementedError(f"Provider {self.provider_name} not implemented")
            except (LLMBlockedError, LLMQuotaError):
                raise  # safety-filter blocks and quota exhaustion are not transient — never retry
            except Exception as exc:
                last_exc = exc
                if attempt < 2:
                    wait = _delays[attempt]
                    log.warning("LLM call failed (attempt %d/3): %s — retrying in %ds", attempt + 1, exc, wait)
                    time.sleep(wait)
        raise last_exc

    def _generate_streaming(self, prompt: str, system_prompt: str = None, temperature: float = None, **kwargs) -> str:
        """Use the provider's streaming API; forward each token to stream_callback.

        Returns the full concatenated text (same contract as generate()).
        Falls back to non-streaming on unsupported providers.
        """
        cb = self.stream_callback
        json_mode = bool(kwargs.get("json_mode", False))
        try:
            if self.provider_name == "ollama":
                return self._stream_ollama(prompt, system_prompt, temperature=temperature, json_mode=json_mode, cb=cb)
            elif self.provider_name == "gemini":
                return self._stream_gemini(prompt, system_prompt, temperature=temperature, json_mode=json_mode, cb=cb)
            elif self.provider_name == "claude":
                return self._stream_claude(prompt, system_prompt, temperature=temperature, cb=cb)
            elif self.provider_name == "openai":
                return self._stream_openai(prompt, system_prompt, temperature=temperature, json_mode=json_mode, cb=cb)
        except (LLMBlockedError, LLMQuotaError):
            raise
        except Exception as exc:
            log.warning("Streaming failed (%s), falling back to non-streaming: %s", type(exc).__name__, exc)
        # Fallback: non-streaming path (stream_callback temporarily disabled to avoid recursion)
        orig_cb, self.stream_callback = self.stream_callback, None
        try:
            return self._generate_ollama(prompt, system_prompt, temperature=temperature, json_mode=json_mode) if self.provider_name == "ollama" \
                else self._generate_gemini(prompt, system_prompt, temperature=temperature, json_mode=json_mode) if self.provider_name == "gemini" \
                else self._generate_claude(prompt, system_prompt, temperature=temperature, json_mode=json_mode) if self.provider_name == "claude" \
                else self._generate_openai(prompt, system_prompt, temperature=temperature, json_mode=json_mode)
        finally:
            self.stream_callback = orig_cb

    @staticmethod
    def _ollama_headers() -> dict:
        """Auth headers for Ollama Cloud (https://ollama.com). Empty for local Ollama."""
        return {"Authorization": f"Bearer {config.ollama_api_key}"} if config.ollama_api_key else {}

    def _stream_ollama(self, prompt: str, system_prompt: str = None, temperature: float = None, json_mode: bool = False, cb=None) -> str:
        url = f"{config.ollama_base_url}/api/generate"
        payload: dict = {"model": config.ollama_model, "prompt": prompt, "stream": True}
        if system_prompt:
            payload["system"] = system_prompt
        if temperature is not None:
            payload["options"] = {"temperature": temperature}
        if json_mode:
            payload["format"] = "json"
        response = requests.post(url, json=payload, headers=self._ollama_headers(), stream=True, timeout=120)
        response.raise_for_status()
        chunks = []
        p_tokens = c_tokens = 0
        for line in response.iter_lines():
            if not line:
                continue
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                continue
            token = data.get("response", "")
            if token:
                if cb:
                    cb(token)
                chunks.append(token)
            if data.get("done"):
                p_tokens = data.get("prompt_eval_count", 0)
                c_tokens = data.get("eval_count", 0)
                break
        self._update_usage(p_tokens, c_tokens)
        return "".join(chunks)

    def _stream_gemini(self, prompt: str, system_prompt: str = None, temperature: float = None, json_mode: bool = False, cb=None) -> str:
        model = genai.GenerativeModel(config.gemini_model)
        full_prompt = f"System Instruction: {system_prompt}\n\nUser Request: {prompt}" if system_prompt else prompt
        gen_config_params = {
            "candidate_count": 1,
            "max_output_tokens": 4096,
            "temperature": temperature if temperature is not None else 0.8,
        }
        if json_mode:
            gen_config_params["response_mime_type"] = "application/json"
        gen_config = genai.types.GenerationConfig(**gen_config_params)
        safety_settings = [
            {"category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_NONE"},
            {"category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE"},
            {"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_NONE"},
            {"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE"},
        ]
        response = model.generate_content(full_prompt, generation_config=gen_config, safety_settings=safety_settings, stream=True)
        chunks = []
        for chunk in response:
            try:
                token = chunk.text
            except Exception:
                continue
            if token:
                if cb:
                    cb(token)
                chunks.append(token)
        full_text = "".join(chunks)
        # Token tracking — usage_metadata only available after consuming the stream
        try:
            if hasattr(response, "usage_metadata"):
                self._update_usage(
                    response.usage_metadata.prompt_token_count,
                    response.usage_metadata.candidates_token_count,
                )
        except Exception:
            pass
        if not full_text:
            raise LLMBlockedError("Gemini streaming returned no content")
        return full_text

    def _stream_claude(self, prompt: str, system_prompt: str = None, temperature: float = None, cb=None) -> str:
        try:
            import anthropic
        except ImportError:
            raise LLMConnectionError("anthropic package not installed. Run: pip install anthropic")
        client = anthropic.Anthropic(api_key=config.anthropic_api_key)
        create_kwargs: dict = {
            "model": config.anthropic_model,
            "max_tokens": config.llm_max_tokens,
            "messages": [{"role": "user", "content": prompt}],
        }
        if system_prompt:
            create_kwargs["system"] = system_prompt
        if temperature is not None:
            create_kwargs["temperature"] = temperature
        chunks = []
        with client.messages.stream(**create_kwargs) as stream:
            for token in stream.text_stream:
                if token:
                    if cb:
                        cb(token)
                    chunks.append(token)
            msg = stream.get_final_message()
            self._update_usage(msg.usage.input_tokens, msg.usage.output_tokens)
        return "".join(chunks)

    def _stream_openai(self, prompt: str, system_prompt: str = None, temperature: float = None, json_mode: bool = False, cb=None) -> str:
        client = _openai_client()
        for max_tokens, is_last in _truncation_budgets():
            create_kwargs = _openai_kwargs(prompt, system_prompt, temperature, json_mode, max_tokens)
            stream = client.chat.completions.create(
                **create_kwargs, stream=True, stream_options={"include_usage": True}
            )
            chunks = []
            prompt_tokens = completion_tokens = 0
            cost_usd = None
            finish_reason = None
            for chunk in stream:
                delta = chunk.choices[0].delta.content if chunk.choices else None
                if delta:
                    if cb:
                        cb(delta)
                    chunks.append(delta)
                if chunk.choices and chunk.choices[0].finish_reason:
                    finish_reason = chunk.choices[0].finish_reason
                if getattr(chunk, "usage", None):
                    prompt_tokens = chunk.usage.prompt_tokens
                    completion_tokens = chunk.usage.completion_tokens
                    cost_usd = _reported_cost(chunk.usage)
            self._update_usage(prompt_tokens, completion_tokens, cost_usd)
            text = "".join(chunks)
            if not _retry_after_truncation(text, finish_reason, max_tokens, is_last):
                return text
        return text

    def _generate_ollama(self, prompt: str, system_prompt: str = None, json_mode: bool = False, temperature: float = None, **kwargs) -> str:
        url = f"{config.ollama_base_url}/api/generate"
        payload = {
            "model": config.ollama_model,
            "prompt": prompt,
            "stream": False,
        }
        if system_prompt:
            payload["system"] = system_prompt
        if temperature is not None:
            payload["options"] = {"temperature": temperature}
        if json_mode:
            payload["format"] = "json"
        
        try:
            response = requests.post(url, json=payload, headers=self._ollama_headers(), timeout=120)
            response.raise_for_status()
            data = response.json()

            # Track usage if available in Ollama response
            # Ollama returns: "eval_count" (completion), "prompt_eval_count" (prompt)
            p_tokens = data.get("prompt_eval_count", 0)
            c_tokens = data.get("eval_count", 0)
            self._update_usage(p_tokens, c_tokens)

            return data.get("response", "")
        except requests.ConnectionError as e:
            log.error("Cannot reach Ollama at %s: %s", url, e)
            raise LLMConnectionError(f"Cannot reach Ollama at {url}") from e
        except Exception as e:
            log.error("Ollama generation failed: %s", e)
            raise LLMConnectionError(f"Ollama generation failed: {e}") from e

    def _generate_gemini(self, prompt: str, system_prompt: str = None, json_mode: bool = False, temperature: float = None, **kwargs) -> str:
        try:
            model = genai.GenerativeModel(config.gemini_model)

            full_prompt = prompt
            if system_prompt:
                full_prompt = f"System Instruction: {system_prompt}\n\nUser Request: {prompt}"

            gen_config_params = {
                "candidate_count": 1,
                "max_output_tokens": 4096,
                "temperature": temperature if temperature is not None else 0.8,
            }

            if json_mode:
                gen_config_params["response_mime_type"] = "application/json"

            generation_config = genai.types.GenerationConfig(**gen_config_params)

            # Disable safety filters
            safety_settings = [
                {"category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_NONE"},
                {"category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE"},
                {"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_NONE"},
                {"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE"},
            ]

            response = model.generate_content(
                full_prompt,
                generation_config=generation_config,
                safety_settings=safety_settings
            )
            
            # Track usage for Gemini
            # usage_metadata is available in the response object
            if hasattr(response, "usage_metadata"):
                p_tokens = response.usage_metadata.prompt_token_count
                c_tokens = response.usage_metadata.candidates_token_count
                self._update_usage(p_tokens, c_tokens)

            text = ""
            try:
                text = response.text
            except Exception:
                # If quick accessor fails, it usually means no valid part was returned
                reason = None
                if response.candidates:
                    reason = response.candidates[0].finish_reason
                    log.warning("Gemini blocked/empty. Reason: %s", reason)
                raise LLMBlockedError(f"Gemini returned no content (reason: {reason})")

            if text:
                return text
            return ""
        except (LLMBlockedError, LLMConnectionError, LLMQuotaError):
            raise  # don't wrap our own exceptions
        except Exception as e:
            # 429 ResourceExhausted = quota exhausted (not transient) — don't fallback or retry
            err_str = str(type(e).__name__)
            if "ResourceExhausted" in err_str or "429" in str(e):
                raise LLMQuotaError(
                    f"Gemini quota exhausted. Check your API quota or switch to a different provider. ({e})"
                ) from e
            log.error("LLM_FALLBACK: Gemini failed (%s: %s), switching to Ollama", type(e).__name__, e)
            # Fallback to Ollama if Gemini fails. If Ollama also fails, chain the
            # original Gemini error into the raised exception so a misconfigured
            # Gemini key isn't lost behind an unrelated Ollama connection error.
            try:
                return self._generate_ollama(prompt, system_prompt, **kwargs)
            except Exception as fallback_exc:
                raise LLMConnectionError(
                    f"Gemini failed ({type(e).__name__}: {e}) and Ollama fallback also failed ({fallback_exc})"
                ) from e

    def _generate_claude(self, prompt: str, system_prompt: str = None, json_mode: bool = False, temperature: float = None, **kwargs) -> str:
        try:
            import anthropic
        except ImportError:
            raise LLMConnectionError("anthropic package not installed. Run: pip install anthropic")
        try:
            client = anthropic.Anthropic(api_key=config.anthropic_api_key)
            create_kwargs = {
                "model": config.anthropic_model,
                "max_tokens": config.llm_max_tokens,
                "messages": [{"role": "user", "content": prompt}],
            }
            if system_prompt:
                create_kwargs["system"] = system_prompt
            if temperature is not None:
                create_kwargs["temperature"] = temperature
            response = client.messages.create(**create_kwargs)
            self._update_usage(response.usage.input_tokens, response.usage.output_tokens)
            return response.content[0].text if response.content else ""
        except (LLMConnectionError, LLMBlockedError):
            raise
        except Exception as e:
            log.error("Claude generation failed: %s", e)
            raise LLMConnectionError(f"Claude generation failed: {e}") from e

    def _generate_openai(self, prompt: str, system_prompt: str = None, json_mode: bool = False, temperature: float = None, **kwargs) -> str:
        try:
            client = _openai_client()
            for max_tokens, is_last in _truncation_budgets():
                create_kwargs = _openai_kwargs(prompt, system_prompt, temperature, json_mode, max_tokens)
                response = client.chat.completions.create(**create_kwargs)
                self._update_usage(
                    response.usage.prompt_tokens, response.usage.completion_tokens,
                    _reported_cost(response.usage),
                )
                text = response.choices[0].message.content or ""
                if not _retry_after_truncation(text, response.choices[0].finish_reason, max_tokens, is_last):
                    return text
            return text
        except (LLMConnectionError, LLMBlockedError):
            raise
        except Exception as e:
            log.error("OpenAI generation failed: %s", e)
            raise LLMConnectionError(f"OpenAI generation failed: {e}") from e


def _openai_client():
    try:
        import openai as openai_lib
    except ImportError:
        raise LLMConnectionError("openai package not installed. Run: pip install openai")
    return openai_lib.OpenAI(
        api_key=config.openai_api_key,
        base_url=config.openai_base_url or None,
    )


def _openai_kwargs(prompt: str, system_prompt: str, temperature: float, json_mode: bool, max_tokens: int) -> dict:
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.append({"role": "user", "content": prompt})
    create_kwargs = {
        "model": config.openai_model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature if temperature is not None else 0.8,
    }
    if json_mode:
        create_kwargs["response_format"] = {"type": "json_object"}
    if "openrouter.ai" in (config.openai_base_url or ""):
        # Ask OpenRouter to include the billed cost in `usage` (see _reported_cost).
        create_kwargs["extra_body"] = {"usage": {"include": True}}
    return create_kwargs


def _reported_cost(usage) -> Optional[float]:
    """Billed USD cost from an OpenAI-compatible `usage` object, if the provider sends it."""
    cost = getattr(usage, "cost", None)
    try:
        return float(cost) if cost is not None else None
    except (TypeError, ValueError):
        return None


# Upper bound for the automatic retry after an empty, truncated response.
_TRUNCATION_RETRY_CAP = 65536


def _truncation_budgets():
    """Yield (max_tokens, is_last): the configured budget, then one doubled retry."""
    first = config.llm_max_tokens
    retry = min(first * 2, _TRUNCATION_RETRY_CAP)
    if retry <= first:
        yield first, True
        return
    yield first, False
    yield retry, True


def _retry_after_truncation(text: str, finish_reason: str, max_tokens: int, is_last: bool) -> bool:
    """True when the call should be repeated with a bigger budget.

    Only an EMPTY truncated answer is retried — typical of reasoning models that
    spend the whole budget thinking. A partial answer is kept (json-repair can
    often recover it) to avoid paying for the call twice.
    """
    if finish_reason == "length" and not text.strip() and not is_last:
        log.warning("LLM spent all max_tokens=%d without answering — retrying with double budget", max_tokens)
        return True
    _warn_if_truncated(text, finish_reason, max_tokens)
    return False


def _warn_if_truncated(text: str, finish_reason: str, max_tokens: int) -> None:
    """Flag output cut off by max_tokens. Reasoning models (DeepSeek, o-series,
    etc.) spend output tokens on thinking first, so a low LLM_MAX_TOKENS can
    leave the visible answer empty and silently push agents onto fallbacks."""
    if finish_reason != "length":
        return
    log.error(
        "LLM output truncated at max_tokens=%d (%s). Raise LLM_MAX_TOKENS "
        "(e.g. 16384) — reasoning models consume the budget before answering.",
        max_tokens,
        "empty response" if not text.strip() else f"{len(text)} chars kept",
    )


class LocalLLM(LLMProvider):
    def __init__(self):
        super().__init__(provider_name="ollama")
