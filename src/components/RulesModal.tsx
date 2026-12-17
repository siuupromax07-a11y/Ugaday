import { X } from 'lucide-react';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0D231B] border border-white/15 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 id="rules-modal-title" className="font-display font-bold text-lg text-white">
            Правила игры «Кто я?»
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть правила"
            className="p-2 rounded-lg text-emerald-100/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm text-emerald-100/85 leading-relaxed">
          <div>
            <h3 className="font-display font-semibold text-white mb-1">
              01. Скрытая карта на лбу
            </h3>
            <p>
              Каждый игрок (до 10 человек за столом) получает секретного персонажа. Вы видите карты всех остальных участников, но ваша собственная карта скрыта.
            </p>
          </div>
          <div>
            <h3 className="font-display font-semibold text-white mb-1">
              02. Два режима загадывания
            </h3>
            <p>
              Выбирайте «Загадывает ИИ» (подходит для компании и одиночной игры с ИИ-ведущим) или «Участник рядом», где каждый игрок тайно придумывает персонажа своему соседу.
            </p>
          </div>
          <div>
            <h3 className="font-display font-semibold text-white mb-1">
              03. Вопросы, таймер и подсказки
            </h3>
            <p>
              В свой ход задавайте вопросы, на которые можно ответить «Да», «Нет» или «Частично». Следите за таймером хода, используйте до 3 подсказок за раунд и называйте своё имя, когда будете уверены.
            </p>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-amber-400 text-zinc-950 font-semibold text-sm hover:bg-amber-300 transition-colors"
          >
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}
