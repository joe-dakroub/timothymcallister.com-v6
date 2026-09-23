// The media gallery a media field opens: the old admin's modal, in behaviour.
//
// Three elements open it — `media-picker` for a single file, `media-multi` for
// a block's photos and `media-browse` for a file row — and each carries its own
// copy of the dialog's markup, because a light element cannot nest another one
// that takes an interpolated prop. The behaviour is one function, here.
//
// What the old modal did, and so what this does: clicking a file selects it —
// one at a time for a single field, any number for a list — and nothing is
// written until Select. Cancel and Close write nothing. Search filters by name
// as you type, the view toggles between the grid and the list, and Upload puts
// files in the folder and selects them. The footer says how many are selected
// out of how many are shown.

/**
 * @param {object} options
 * @param {HTMLDialogElement} options.dialog
 * @param {() => string} options.folder
 * @param {boolean} options.multiple
 * @param {() => string[]} options.current   the keys the field holds now
 * @param {(keys: string[]) => void} options.choose
 * @param {AbortSignal} options.signal
 * @returns {{ invalidate: () => void }}
 */
export function wireGallery({ dialog, folder, multiple, current, choose, signal }) {
  const slot = /** @type {HTMLElement} */ (dialog.querySelector('.media-gallery-slot'));
  wireTileMenus(slot, signal);
  const count = /** @type {HTMLElement} */ (dialog.querySelector('[data-count]'));
  const search = /** @type {HTMLInputElement} */ (dialog.querySelector('[data-search]'));
  const upload = /** @type {HTMLInputElement} */ (dialog.querySelector('[data-gallery-upload]'));
  const views = /** @type {HTMLButtonElement[]} */ ([...dialog.querySelectorAll('[data-view]')]);

  /** @type {Set<string>} */
  let selected = new Set();
  let view = 'grid';
  let loaded = false;

  /** Every row the fragment drew — a tile's cell in the grid, a row in the list. */
  const rows = () => /** @type {HTMLElement[]} */ ([...slot.querySelectorAll('[data-key]')]);
  const shown = () => rows().filter((row) => !(row.closest('.media-gallery-cell, tr') ?? row).hidden);

  const mark = () => {
    for (const row of rows()) row.setAttribute('aria-pressed', String(selected.has(row.dataset.key ?? '')));
    count.textContent = `${selected.size} selected · ${shown().length} files`;
    for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  };

  const filter = () => {
    const q = search.value.trim().toLowerCase();
    for (const row of rows()) {
      const box = /** @type {HTMLElement} */ (row.closest('.media-gallery-cell, tr') ?? row);
      box.hidden = Boolean(q) && !(row.dataset.key ?? '').toLowerCase().includes(q);
    }
    mark();
  };

  const load = async () => {
    const res = await fetch(`/media?folder=${encodeURIComponent(folder())}&view=${view}&picker=1&fragment=grid`);
    if (res.ok) slot.setHTMLUnsafe(await res.text());
    filter();

    // After a frame: the rows were inserted a moment ago and have not been laid
    // out, so scrolling now measures a box that is about to move.
    const first = slot.querySelector('[aria-pressed="true"]');
    if (first) requestAnimationFrame(() => first.scrollIntoView({ block: 'center' }));
  };

  dialog.addEventListener(
    'toggle',
    async () => {
      if (!dialog.open) return;
      selected = new Set(current());
      if (!loaded) {
        loaded = true;
        await load();
      } else {
        filter();
      }
    },
    { signal },
  );

  // A click on a file selects it. Its links go to the asset page on the media
  // page; here they mean "this one". The ⋯ menu on a tile keeps its own links.
  slot.addEventListener(
    'click',
    (event) => {
      const node = /** @type {Element} */ (event.target);
      if (node.closest('.media-tile-menu-wrap, audio')) return;
      const row = /** @type {HTMLElement|null} */ (node.closest('[data-key]'));
      if (!row) return;

      event.preventDefault();
      const key = row.dataset.key ?? '';
      if (multiple) {
        if (selected.has(key)) selected.delete(key);
        else selected.add(key);
      } else {
        selected = new Set([key]);
      }
      mark();
    },
    { signal },
  );

  // Select writes the selection back — in the order the field already had, with
  // anything new after it, which is how the old modal's set came out.
  /** @type {HTMLElement} */ (dialog.querySelector('[data-select]')).addEventListener(
    'click',
    () => {
      const had = current().filter((key) => selected.has(key));
      choose([...had, ...[...selected].filter((key) => !had.includes(key))]);
      dialog.close();
    },
    { signal },
  );

  search.addEventListener('input', filter, { signal });

  for (const button of views) {
    button.addEventListener(
      'click',
      () => {
        view = button.dataset.view ?? 'grid';
        load();
      },
      { signal },
    );
  }

  // Upload into this folder; what arrives is selected, the way the old modal
  // did it, and the list is fetched again so it is there to see.
  const send = async (/** @type {FileList|File[]} */ files) => {
    for (const file of files) {
      const body = new FormData();
      body.append('file', file);
      body.append('folder', folder());
      const res = await fetch('/api/upload', { method: 'POST', body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        count.textContent = data.error || `The upload failed (${res.status}).`;
        return;
      }
      if (multiple) selected.add(data.key);
      else selected = new Set([data.key]);
    }
    await load();
  };

  upload.addEventListener(
    'change',
    () => {
      if (upload.files?.length) send([...upload.files]);
      upload.value = '';
    },
    { signal },
  );

  const card = /** @type {HTMLElement} */ (dialog.querySelector('.media-gallery-card'));
  card.addEventListener('dragover', (event) => event.preventDefault(), { signal });
  card.addEventListener(
    'drop',
    (event) => {
      event.preventDefault();
      if (event.dataTransfer?.files.length) send([...event.dataTransfer.files]);
    },
    { signal },
  );

  // An upload from the field itself makes the list stale.
  return { invalidate: () => { loaded = false; } };
}

/**
 * The old tile menu's two actions that need a script: Copy URL and Delete.
 * Edit and Download are links, and the menu itself is a `<details>`. This also
 * gives the menus what the old one had: one open at a time, Escape to close,
 * and a click elsewhere to close.
 *
 * Used by the media library's grid and by every field's gallery, which load the
 * same fragment.
 *
 * @param {HTMLElement} root
 * @param {AbortSignal} signal
 */
export function wireTileMenus(root, signal) {
  const open = () => /** @type {HTMLDetailsElement[]} */ ([...root.querySelectorAll('.media-tile-menu-wrap[open]')]);

  root.addEventListener(
    'toggle',
    (event) => {
      const details = /** @type {HTMLDetailsElement} */ (event.target);
      if (!details.matches?.('.media-tile-menu-wrap') || !details.open) return;
      for (const other of open()) if (other !== details) other.open = false;
    },
    { signal, capture: true },
  );

  root.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      const details = /** @type {HTMLDetailsElement|null} */ (/** @type {Element} */ (event.target).closest?.('.media-tile-menu-wrap[open]'));
      if (!details) return;
      // Stopped here, or Escape would also close the dialog the menu is in.
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      /** @type {HTMLElement|null} */ (details.querySelector('summary'))?.focus();
    },
    { signal },
  );

  document.addEventListener(
    'click',
    (event) => {
      for (const details of open()) if (!details.contains(/** @type {Node} */ (event.target))) details.open = false;
    },
    { signal },
  );

  root.addEventListener(
    'click',
    async (event) => {
      const node = /** @type {Element} */ (event.target);

      const copy = /** @type {HTMLElement|null} */ (node.closest('[data-copy]'));
      if (copy) {
        event.preventDefault();
        const url = new URL(copy.dataset.copy ?? '', location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = 'Copied';
          setTimeout(() => { copy.textContent = 'Copy URL'; }, 1500);
        } catch {
          // The old menu swallowed this too: a browser that refuses the
          // clipboard leaves the URL one click away under Edit.
        }
        return;
      }

      const remove = /** @type {HTMLElement|null} */ (node.closest('[data-delete]'));
      if (!remove) return;
      event.preventDefault();

      const key = remove.dataset.delete ?? '';
      if (!confirm(`Delete ${key}? This cannot be undone.`)) return;

      const res = await fetch(`/api/media/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(`Delete failed: ${data.error || res.status}`);
        return;
      }
      remove.closest('.media-gallery-cell, tr')?.remove();
    },
    { signal },
  );
}
