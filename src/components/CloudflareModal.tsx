import { useState } from 'react';
import { Check, Copy, Download, Server, X } from 'lucide-react';

interface CloudflareModalProps {
  open: boolean;
  workerUrl: string;
  onSaveWorkerUrl: (url: string) => void;
  onClose: () => void;
}

const DOWNLOAD_FILES = [
  { name: 'index.html', label: 'index.html (HTML)' },
  { name: 'styles.css', label: 'styles.css (CSS)' },
  { name: 'app.js', label: 'app.js (JS)' },
  { name: 'worker.js', label: 'worker.js (Cloudflare Worker)' },
  { name: 'wrangler.toml', label: 'wrangler.toml' },
];

export function CloudflareModal({
  open,
  workerUrl,
  onSaveWorkerUrl,
  onClose,
}: CloudflareModalProps) {
  const [draft, setDraft] = useState(workerUrl);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const deploySnippet = `cd cloudflare-deploy\nnpx wrangler secret put GEMINI_API_KEY\nnpx wrangler deploy`;

  const handleCopy = () => {
    if (navigator.clipboard && window.isSecureContext) {
      void navigator.clipboard.writeText(deploySnippet).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cf-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#0D231B] border border-white/15 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 text-amber-300" />
            <h2 id="cf-modal-title" className="font-display font-bold text-lg text-white">
              Деплой на Cloudflare (HTML / CSS / JS + Worker)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-2 rounded-lg text-emerald-100/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-emerald-100/80 leading-relaxed mb-4">
          В корне репозитория добавлен <code className="font-mono text-amber-200">wrangler.toml</code> — при подключении GitHub к <strong>Cloudflare Workers</strong> (команда сборки <code className="font-mono">npm run build</code>, деплой <code className="font-mono">npx wrangler deploy</code>) сайт и WebSocket-комнаты (<code className="font-mono">/ws</code>) разворачиваются вместе на одном домене. Если фронтенд на <strong>Cloudflare Pages</strong>, укажите адрес воркера ниже.
        </p>

        {/* Direct Download Buttons */}
        <div className="rounded-xl bg-black/30 border border-white/10 p-3.5 mb-4">
          <div className="text-xs font-semibold text-emerald-100/80 mb-2.5">
            Скачать готовые файлы для загрузки в Cloudflare:
          </div>
          <div className="flex flex-wrap gap-2">
            {DOWNLOAD_FILES.map((file) => (
              <a
                key={file.name}
                href={`/api/cloudflare-files/${file.name}`}
                download={file.name}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-amber-300" />
                <span>{file.label}</span>
              </a>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-black/40 border border-white/10 p-3.5 mb-4">
          <div className="flex items-center justify-between text-xs text-emerald-100/60 mb-2">
            <span>Или задеплоить одной командой через Wrangler</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Скопировано' : 'Копировать'}</span>
            </button>
          </div>
          <pre className="font-mono text-xs text-emerald-50 overflow-x-auto leading-relaxed">
            {deploySnippet}
          </pre>
        </div>

        <label className="block text-xs font-medium text-emerald-100/80 mb-1.5">
          Адрес вашего Cloudflare Worker WebSocket (если фронтенд на Cloudflare Pages)
        </label>
        <input
          type="url"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="wss://kto-ya-multiplayer.<user>.workers.dev/ws"
          className="w-full rounded-xl bg-black/35 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-emerald-100/35 focus:outline-none focus:ring-2 focus:ring-amber-400 mb-4"
        />

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              setDraft('');
              onSaveWorkerUrl('');
              onClose();
            }}
            className="px-4 py-2 rounded-xl text-sm font-medium text-emerald-100/80 hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            Использовать встроенный сервер
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveWorkerUrl(draft.trim());
              onClose();
            }}
            className="px-5 py-2 rounded-xl text-sm font-semibold bg-amber-400 text-zinc-950 hover:bg-amber-300 transition-colors whitespace-nowrap"
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
