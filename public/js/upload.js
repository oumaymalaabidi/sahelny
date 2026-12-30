import { validateUploadFile } from '/shared/validators.js';
import { escapeHTML, humanFileSize } from './format.js';
import { icon, toast } from './ui.js';

function slotInnerMarkup(slotMeta, file, error) {
  if (file) {
    return `
      <input type="file" class="hidden" accept=".pdf,.jpg,.jpeg,.png" data-file-input="${slotMeta.slot}" />
      <div class="flex flex-col gap-2 p-3">
        <div class="file-chip">
          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-emerald-600">${icon('file', 'h-4 w-4')}</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[0.72rem] font-extrabold">${escapeHTML(file.name)}</p>
            <p class="text-[0.62rem] font-medium text-emerald-600/70">${escapeHTML(humanFileSize(file.size))} · ready for OCR</p>
          </div>
          <button type="button" class="rounded-lg p-1.5 text-emerald-500 hover:bg-white hover:text-rose-500" data-remove-file="${slotMeta.slot}" aria-label="Remove file">
            ${icon('trash', 'h-3.5 w-3.5')}
          </button>
        </div>
        <button type="button" class="self-start rounded-lg border border-slate-200 bg-white px-2 py-1 text-[0.62rem] font-bold text-slate-500 hover:border-slate-300 hover:text-slate-700" data-replace-file="${slotMeta.slot}">
          Replace file
        </button>
      </div>
      ${error ? `<p class="px-3 pb-3 text-[0.65rem] font-semibold text-rose-600">${escapeHTML(error)}</p>` : ''}
    `;
  }

  return `
    <input type="file" id="file-${slotMeta.slot}" class="hidden" accept=".pdf,.jpg,.jpeg,.png" data-file-input="${slotMeta.slot}" />
    <label class="drop-label" for="file-${slotMeta.slot}">
      <span class="grid h-9 w-9 place-items-center rounded-xl bg-white text-slate-400 shadow-sm">${icon('upload', 'h-4 w-4')}</span>
      <span class="text-[0.72rem] font-extrabold text-slate-700">${escapeHTML(slotMeta.title)}</span>
      <span class="text-[0.62rem] leading-4 text-slate-400">${escapeHTML(slotMeta.hint || 'Drop a PDF, JPG, or PNG — or click to browse')}</span>
      ${slotMeta.required ? `<span class="rounded-full bg-amber-50 px-2 py-0.5 text-[0.58rem] font-bold text-amber-700">Required</span>` : `<span class="rounded-full bg-slate-100 px-2 py-0.5 text-[0.58rem] font-bold text-slate-500">Optional</span>`}
    </label>
    <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
      <span class="text-[0.58rem] font-medium text-slate-400">PDF, JPG, PNG · max 5 MB</span>
      ${
        slotMeta.sampleUrl
          ? `<div class="flex items-center gap-1.5">
              <a href="${slotMeta.sampleUrl}" target="_blank" rel="noopener" class="rounded-md px-1.5 py-0.5 text-[0.6rem] font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-600">Preview</a>
              <button type="button" class="rounded-md bg-emerald-50 px-2 py-1 text-[0.6rem] font-bold text-emerald-700 hover:bg-emerald-100" data-use-sample="${slotMeta.slot}">Use demo PDF</button>
            </div>`
          : ''
      }
    </div>
    ${error ? `<p class="px-3 pb-2 text-[0.65rem] font-semibold text-rose-600">${escapeHTML(error)}</p>` : ''}
  `;
}

export function uploadSlotMarkup(slotMeta, file = null, error = '') {
  return `
    <div class="upload-slot ${file ? 'has-file' : ''}" data-upload-slot="${slotMeta.slot}" data-sample-url="${slotMeta.sampleUrl || ''}" data-sample-name="${slotMeta.sampleName || ''}">
      ${slotInnerMarkup(slotMeta, file, error)}
    </div>
  `;
}

export function bindUploadSlots(container, { files, slotMetas, onChange, onError } = {}) {
  if (!container || container.dataset.uploadsBound === '1') return;
  container.dataset.uploadsBound = '1';
  const metaMap = new Map(slotMetas.map((meta) => [meta.slot, meta]));
  const errors = new Map();

  const slotFor = (node) => node?.closest?.('[data-upload-slot]');
  const refresh = (slot) => {
    const element = container.querySelector(`[data-upload-slot="${slot}"]`);
    const meta = metaMap.get(slot);
    if (!element || !meta) return;
    const file = files[slot] || null;
    element.classList.toggle('has-file', Boolean(file));
    element.innerHTML = slotInnerMarkup(meta, file, errors.get(slot) || '');
  };

  const acceptFile = async (slot, rawFile) => {
    const meta = metaMap.get(slot);
    if (!meta || !rawFile) return;
    const validationError = validateUploadFile(rawFile, 5);
    if (validationError) {
      errors.set(slot, validationError);
      refresh(slot);
      toast(validationError, 'error');
      onError?.(validationError, slot);
      return;
    }
    const file = rawFile instanceof File ? rawFile : new File([rawFile], meta.sampleName || 'document.pdf', { type: 'application/pdf' });
    errors.delete(slot);
    files[slot] = file;
    refresh(slot);
    onChange?.(slot, file);
  };

  container.addEventListener('change', (event) => {
    const input = event.target.closest('[data-file-input]');
    if (!input) return;
    const slot = input.dataset.fileInput;
    acceptFile(slot, input.files?.[0]);
  });

  container.addEventListener('click', (event) => {
    const removeButton = event.target.closest('[data-remove-file]');
    if (removeButton) {
      const slot = removeButton.dataset.removeFile;
      files[slot] = null;
      errors.delete(slot);
      refresh(slot);
      onChange?.(slot, null);
      return;
    }

    const replaceButton = event.target.closest('[data-replace-file]');
    if (replaceButton) {
      const slot = replaceButton.dataset.replaceFile;
      container.querySelector(`[data-file-input="${slot}"]`)?.click();
      return;
    }

    const sampleButton = event.target.closest('[data-use-sample]');
    if (sampleButton) {
      event.preventDefault();
      const slot = sampleButton.dataset.useSample;
      const element = container.querySelector(`[data-upload-slot="${slot}"]`);
      const url = element?.dataset.sampleUrl;
      const name = element?.dataset.sampleName || `${slot}.pdf`;
      if (!url) return;
      sampleButton.disabled = true;
      sampleButton.textContent = 'Loading...';
      fetch(url)
        .then((response) => {
          if (!response.ok) throw new Error('Could not load the demo document.');
          return response.blob();
        })
        .then((blob) => acceptFile(slot, new File([blob], name, { type: 'application/pdf' })))
        .catch((error) => {
          toast(error.message, 'error');
          sampleButton.disabled = false;
          sampleButton.textContent = 'Use demo PDF';
        });
    }
  });

  container.addEventListener('dragover', (event) => {
    const slot = slotFor(event.target);
    if (!slot) return;
    event.preventDefault();
    slot.classList.add('drag-over');
  });

  container.addEventListener('dragleave', (event) => {
    const slot = slotFor(event.target);
    if (!slot) return;
    if (slot.contains(event.relatedTarget)) return;
    slot.classList.remove('drag-over');
  });

  container.addEventListener('drop', (event) => {
    const slot = slotFor(event.target);
    if (!slot) return;
    event.preventDefault();
    slot.classList.remove('drag-over');
    const slotName = slot.dataset.uploadSlot;
    acceptFile(slotName, event.dataTransfer?.files?.[0]);
  });
}
