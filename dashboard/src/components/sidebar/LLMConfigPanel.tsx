'use client';

export interface LLMConfig {
  llm_provider: string;
  gemini_api_key: string;
  has_gemini_key: boolean;
  anthropic_api_key: string;
  anthropic_model: string;
  has_anthropic_key: boolean;
  openai_api_key: string;
  openai_model: string;
  has_openai_key: boolean;
  openai_base_url: string;
  llm_max_tokens: number | null;
  ollama_base_url: string;
  ollama_model: string;
}

export const DEFAULT_LLM_CONFIG: LLMConfig = {
  llm_provider: 'gemini',
  gemini_api_key: '',
  has_gemini_key: false,
  anthropic_api_key: '',
  anthropic_model: 'claude-sonnet-4-6',
  has_anthropic_key: false,
  openai_api_key: '',
  openai_model: 'gpt-4o',
  has_openai_key: false,
  openai_base_url: '',
  llm_max_tokens: 4096,
  ollama_base_url: 'http://localhost:11434',
  ollama_model: 'llama3',
};

interface LLMConfigPanelProps {
  config: LLMConfig;
  onChange: (config: LLMConfig) => void;
}

export function LLMConfigPanel({ config, onChange }: LLMConfigPanelProps) {
  const inputClass =
    'w-full bg-spear-bg-dark border border-spear-border rounded p-2 text-sm text-spear-text outline-none focus:border-spear-neon-cyan';
  const set = (patch: Partial<LLMConfig>) => onChange({ ...config, ...patch });
  const showMaxTokens = config.llm_provider === 'claude' || config.llm_provider === 'openai';

  return (
    <div className="space-y-4">
      <div>
        <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">LLM Provider</label>
        <select
          value={config.llm_provider}
          onChange={e => set({ llm_provider: e.target.value })}
          className={inputClass}
        >
          <option value="gemini">Google Gemini</option>
          <option value="claude">Claude (Anthropic)</option>
          <option value="openai">OpenAI</option>
          <option value="ollama">Ollama (Local)</option>
        </select>
      </div>

      {config.llm_provider === 'gemini' && (
        <div>
          <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Gemini API Key</label>
          <input
            type="password"
            value={config.gemini_api_key}
            onChange={e => set({ gemini_api_key: e.target.value })}
            placeholder={config.has_gemini_key ? '********' : 'Enter API Key'}
            className={inputClass}
          />
        </div>
      )}

      {config.llm_provider === 'claude' && (
        <>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Anthropic API Key</label>
            <input
              type="password"
              value={config.anthropic_api_key}
              onChange={e => set({ anthropic_api_key: e.target.value })}
              placeholder={config.has_anthropic_key ? '********' : 'sk-ant-...'}
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Model</label>
            <input
              type="text"
              value={config.anthropic_model}
              onChange={e => set({ anthropic_model: e.target.value })}
              className={inputClass}
            />
          </div>
        </>
      )}

      {config.llm_provider === 'openai' && (
        <>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">OpenAI API Key</label>
            <input
              type="password"
              value={config.openai_api_key}
              onChange={e => set({ openai_api_key: e.target.value })}
              placeholder={config.has_openai_key ? '********' : 'sk-...'}
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Model</label>
            <input
              type="text"
              value={config.openai_model}
              onChange={e => set({ openai_model: e.target.value })}
              placeholder="gpt-4o / deepseek/deepseek-v4.1-flash"
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Base URL (optional)</label>
            <input
              type="text"
              value={config.openai_base_url}
              onChange={e => set({ openai_base_url: e.target.value })}
              placeholder="https://openrouter.ai/api/v1"
              className={inputClass}
            />
            <p className="text-xs text-spear-text-muted mt-1">
              Leave empty for OpenAI. Set it for OpenAI-compatible providers (OpenRouter, Together, Groq...).
            </p>
          </div>
        </>
      )}

      {showMaxTokens && (
        <div>
          <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Max Output Tokens</label>
          <input
            type="number"
            min={256}
            max={200000}
            step={256}
            value={config.llm_max_tokens ?? ''}
            onChange={e => set({ llm_max_tokens: e.target.value ? Number(e.target.value) : null })}
            className={inputClass}
          />
          <p className="text-xs text-spear-text-muted mt-1">
            Raise it for reasoning models: thinking tokens count toward this limit.
          </p>
        </div>
      )}

      {config.llm_provider === 'ollama' && (
        <>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Ollama Base URL</label>
            <input
              type="text"
              value={config.ollama_base_url}
              onChange={e => set({ ollama_base_url: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className="text-xs text-spear-text-muted uppercase font-bold block mb-2">Model Name</label>
            <input
              type="text"
              value={config.ollama_model}
              onChange={e => set({ ollama_model: e.target.value })}
              className={inputClass}
            />
          </div>
        </>
      )}
    </div>
  );
}
