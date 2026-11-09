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
//
// Browser only in what it does, but imported by the elements' modules, which
// the server also loads to render them — so nothing at module scope may touch
// `document` unguarded.

import { target } from './dom.js';

// ---------------------------------------------------------------------------
// Invoker commands, for a browser that has none.
//
// Browse opens the gallery with `command="show-modal"`, and Close and Cancel
// shut it with `command="close"`: the platform's own invoker, which needs no
// script at all. It is new — Safari 26.2 and Firefox 144 — and in a browser
// older than that those buttons do nothing. One delegated click handler per
// document stands in for the three commands a dialog here is given, and only
// where the property the feature adds is missing. A symbol on the document
// rather than a module variable, because every element that imports this
// module may carry its own copy of it.

const INVOKERS = Symbol.for('tmc.invoker-fallback');

if (
  typeof document !== 'undefined' &&
  typeof HTMLButtonElement !== 'undefined' &&
  !('commandForElement' in HTMLButtonElement.prototype) &&
  !(/** @type {any} */ (document)[INVOKERS])
) {
  /** @type {any} */ (document)[INVOKERS] = true;
  document.addEventListener('click', invoke);
}

/**
 * What a `<button commandfor command>` does natively, for a `<dialog>` target.
 *
 * @param {MouseEvent} event
 */
function invoke(event) {
  if (event.defaultPrevented) return;
  const button = /** @type {HTMLButtonElement|undefined} */ (
    event.composedPath().find((node) => node instanceof HTMLButtonElement && node.hasAttribute('commandfor'))
  );
  // A submit button in a form submits; the platform ignores its command.
  if (!button || button.disabled || (button.form && button.type !== 'button')) return;

  const root = /** @type {Document|ShadowRoot} */ (button.getRootNode());
  const dialog = root.getElementById(button.getAttribute('commandfor') ?? '');
  if (!(dialog instanceof HTMLDialogElement)) return;

  const command = (button.getAttribute('command') ?? '').toLowerCase();
  if (command === 'show-modal') {
    if (!dialog.open) dialog.showModal();
  } else if (command === 'close') {
    if (dialog.open) dialog.close(button.hasAttribute('value') ? button.value : undefined);
  } else if (command === 'request-close') {
    if (!dialog.open) return;
    const request = /** @type {any} */ (dialog).requestClose;
    if (typeof request === 'function') request.call(dialog, button.hasAttribute('value') ? button.value : undefined);
    else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
  }
}


/**
 * @param {object} options
 * @param {HTMLDialogElement} options.dialog
 * @param {() => string} options.folder
 * @param {boolean} options.multiple
 * @param {() => string[]} options.current   the keys the field holds now
 * @param {(keys: string[]) => void} options.choose
 * @param {AbortSignal} options.signal
 * @param {boolean} [options.browse] offer every folder, not only `folder`:
 *   the gallery opens on `folder`, a Folder control lists the others, and an
 *   upload still goes to `folder`
 * @returns {{ invalidate: () => void }}
 */
export function wireGallery({ dialog, folder, multiple, current, choose, signal, browse = false }) {
  const slot = /** @type {HTMLElement} */ (dialog.querySelector('.media-gallery-slot'));
  const count = /** @type {HTMLElement} */ (dialog.querySelector('[data-count]'));
  const search = /** @type {HTMLInputElement} */ (dialog.querySelector('[data-search]'));
  const upload = /** @type {HTMLInputElement} */ (dialog.querySelector('[data-gallery-upload]'));
  const views = /** @type {HTMLButtonElement[]} */ ([...dialog.querySelectorAll('[data-view]')]);

  // The dialog is named by its heading. The page writes both ids, and they are
  // said again here from the dialog's own: `file-rows` copies a row, gallery
  // and all, and gives the copy's dialog a new id before it connects — the
  // heading's would still be the original's.
  const heading = dialog.querySelector('h2');
  if (heading && dialog.id) {
    heading.id = `${dialog.id}-title`;
    dialog.setAttribute('aria-labelledby', heading.id);
  }

  // A click on the backdrop closes it, as the old modal's did. `closedby="any"`
  // on the dialog is that, where the browser has it; where it does not, a
  // click whose target is the dialog itself and whose point is outside its box
  // landed on the backdrop.
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener(
      'click',
      (event) => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        const inside =
          box.top <= event.clientY && event.clientY <= box.bottom &&
          box.left <= event.clientX && event.clientX <= box.right;
        if (!inside) dialog.close();
      },
      { signal },
    );
  }

  /** @type {Set<string>} */
  let selected = new Set();
  let view = 'grid';
  let loaded = false;

  /** Every row the fragment drew — a tile in the grid, a row in the list. */
  const rows = () => /** @type {HTMLElement[]} */ ([...slot.querySelectorAll('[data-key]')]);
  const shown = () => rows().filter((row) => !(row.closest('.media-gallery-cell, tr') ?? row).hidden);

  /**
   * The control that carries a row's state: the tile, which is a button here,
   * or the list row's selection button. A row itself is not a control, and
   * `aria-pressed` on an `<a>` or a `<tr>` told a screen reader nothing.
   */
  const control = (/** @type {HTMLElement} */ row) =>
    row.matches('button') ? row : /** @type {HTMLElement|null} */ (row.querySelector('.media-gallery-check'));

  const mark = () => {
    for (const row of rows()) control(row)?.setAttribute('aria-pressed', String(selected.has(row.dataset.key ?? '')));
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

  // While the files load or an upload is sent, the slot holds a spinner. What
  // it held before is kept, so a failure can put it back rather than leave the
  // gallery empty.
  /** @type {Node[]|null} */
  let kept = null;
  const wait = () => {
    if (kept) return;
    kept = [...slot.childNodes];
    const box = document.createElement('div');
    box.className = 'media-gallery-body media-gallery-loading';
    const spinner = document.createElement('progress');
    spinner.className = 'loading-spinner';
    spinner.setAttribute('aria-label', 'Loading');
    box.append(spinner);
    slot.replaceChildren(box);
  };
  const unwait = () => {
    if (kept) slot.replaceChildren(...kept);
    kept = null;
  };

  // The folder listed, where it can be another than the one uploads go to.
  /** @type {string|null} */
  let listing = null;
  const listed = () => listing ?? folder();
  const title = dialog.querySelector('h2');

  const load = async () => {
    wait();
    let failed = '';
    try {
      const chooser = browse ? '&folders=1' : '';
      const res = await fetch(`/media?folder=${encodeURIComponent(listed())}&view=${view}&picker=1${chooser}&fragment=grid`);
      if (!res.ok) throw new Error(`The files could not be loaded (${res.status}).`);
      const markup = await res.text();
      kept = null;
      slot.setHTMLUnsafe(markup);
      if (browse && title) title.textContent = `Choose from ${listed() || 'all folders'}`;
    } catch (err) {
      unwait();
      loaded = false;
      failed = /** @type {Error} */ (err).message || 'The files could not be loaded.';
    }
    filter();
    // After `filter`, which writes the count: the reason stays until the next
    // thing the editor does.
    if (failed) count.textContent = failed;

    // After a frame: the rows were inserted a moment ago and have not been laid
    // out, so scrolling now measures a box that is about to move.
    const first = slot.querySelector('[aria-pressed="true"]');
    if (first) requestAnimationFrame(() => first.scrollIntoView({ block: 'center' }));
  };

  // The Folder control arrives with the files (`folders=1`), so it is read
  // from the slot each time.
  if (browse) {
    slot.addEventListener(
      'change',
      (event) => {
        const select = target(event).closest('select[data-gallery-folder]');
        if (!(select instanceof HTMLSelectElement)) return;
        listing = select.value;
        load();
      },
      { signal },
    );
  }

  wireTilePlayers(slot, signal);
  wireTileMenus(slot, signal, {
    // The count is the gallery's live line, so a refusal is said there, and
    // stays until the next click redraws it.
    report: (text, error) => {
      if (error) count.textContent = text;
    },
    removed: (key) => {
      selected.delete(key);
      mark();
    },
  });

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

  // A click on a file selects it: a tile is a toggle button here, and a list
  // row is chosen from its selection button or from anywhere on the row. The ⋯
  // menu keeps its own links, and a player plays.
  slot.addEventListener(
    'click',
    (event) => {
      const node = target(event);
      if (node.closest('.media-tile-menu-wrap, .media-tile-play, audio')) return;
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
    wait();
    for (const file of files) {
      const body = new FormData();
      body.append('file', file);
      body.append('folder', folder());
      let res;
      /** @type {any} */
      let data = {};
      try {
        res = await fetch('/api/upload', { method: 'POST', body });
        data = await res.json().catch(() => ({}));
      } catch {}
      if (!res?.ok) {
        unwait();
        count.textContent = data.error || `The upload of ${file.name} failed${res ? ` (${res.status})` : ''}.`;
        return;
      }
      if (multiple) selected.add(data.key);
      else selected = new Set([data.key]);
    }
    // What arrived is in the upload folder; show that one, or it is selected
    // and nowhere to be seen.
    listing = null;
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
 * Puts an open tile menu under its ⋯, right edges aligned, or above it when
 * there is no room below. A fixed box is placed against the viewport — or
 * against an ancestor with a transform or containment, if one is ever added —
 * so the menu is first put at 0,0 and the difference is where that landed.
 *
 * @param {HTMLDetailsElement} details
 */
function place(details) {
  const menu = /** @type {HTMLElement|null} */ (details.querySelector('.media-tile-menu'));
  const button = details.querySelector('summary');
  if (!menu || !button) return;
  Object.assign(menu.style, { position: 'fixed', top: '0px', left: '0px', right: 'auto', margin: '0' });
  const origin = menu.getBoundingClientRect();
  const at = button.getBoundingClientRect();
  const gap = 4;
  const below = at.bottom + gap + origin.height <= innerHeight;
  const top = below ? at.bottom + gap : Math.max(gap, at.top - gap - origin.height);
  const left = Math.max(gap, at.right - origin.width);
  menu.style.top = `${top - origin.top}px`;
  menu.style.left = `${left - origin.left}px`;
}

/** Gives a closed menu back to the stylesheet. @param {HTMLDetailsElement} details */
function unplace(details) {
  const menu = /** @type {HTMLElement|null} */ (details.querySelector('.media-tile-menu'));
  for (const name of ['position', 'top', 'left', 'right', 'margin']) menu?.style.removeProperty(name);
}

/**
 * The old tile menu's two actions that need a script: Copy URL and Delete.
 * Edit and Download are links, and the menu itself is a `<details>`. This also
 * gives the menus what the old one had — one open at a time, and a click
 * elsewhere to close — and the keyboard a menu promises, the same one the block
 * kebab has: opening one focuses its first action, the arrow keys, Home and End
 * move between actions, Escape closes it and returns to ⋯, and Tab closes it and
 * moves on.
 *
 * Used by the media library's grid and by every field's gallery, which load the
 * same fragment.
 *
 * @param {HTMLElement} root
 * @param {AbortSignal} signal
 * @param {object} [hooks]
 * @param {(text: string, error: boolean) => void} [hooks.report]
 *   where a result is said; by default the page's `[data-tile-status]` line
 * @param {(key: string) => void} [hooks.removed]  after a file's row is gone
 */
export function wireTileMenus(root, signal, { report, removed } = {}) {
  const open = () => /** @type {HTMLDetailsElement[]} */ ([...root.querySelectorAll('.media-tile-menu-wrap[open]')]);
  const actions = (/** @type {HTMLDetailsElement} */ details) =>
    /** @type {HTMLElement[]} */ ([...details.querySelectorAll('.media-tile-menu :is(a[href], button:not(:disabled))')]);

  // The page's status line, under its flashes: a result is a new paragraph in
  // it, so an error is an alert and stays until the next thing the editor does.
  const say = report ?? ((text, error) => {
    const line = root.querySelector('[data-tile-status]') ?? document.querySelector('[data-tile-status]');
    if (!line) return;
    if (!text) return line.replaceChildren();
    const p = document.createElement('p');
    p.className = error ? 'flash err' : 'flash ok';
    p.setAttribute('role', error ? 'alert' : 'status');
    p.textContent = text;
    line.replaceChildren(p);
  });

  root.addEventListener(
    'toggle',
    (event) => {
      const details = /** @type {HTMLDetailsElement} */ (event.target);
      if (!details.matches?.('.media-tile-menu-wrap')) return;
      if (!details.open) return unplace(details);
      for (const other of open()) if (other !== details) other.open = false;
      if (!report) say('', false);
      place(details);
      actions(details)[0]?.focus({ preventScroll: true });
    },
    { signal, capture: true },
  );

  // The list scrolls inside its own box, which cut off a menu opened on one of
  // its last rows. An open menu is fixed to the viewport beside its ⋯ instead,
  // and follows it while anything scrolls. The guide's way is a popover with
  // anchor positioning; this is its fallback, for a menu that has to stay a
  // `<details>` so it works with no script — where it is the ported
  // `position: absolute` under the button again.
  const follow = () => { for (const details of open()) place(details); };
  document.addEventListener('scroll', follow, { signal, capture: true, passive: true });
  window.addEventListener('resize', follow, { signal });

  root.addEventListener(
    'keydown',
    (event) => {
      const details = /** @type {HTMLDetailsElement|null} */ (target(event).closest?.('.media-tile-menu-wrap[open]'));
      if (!details) return;

      const items = actions(details);
      const at = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      const focus = (/** @type {number} */ i) => items[(i + items.length) % items.length]?.focus();

      if (event.key === 'ArrowDown') { event.preventDefault(); focus(at + 1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); focus(at < 0 ? -1 : at - 1); }
      else if (event.key === 'Home') { event.preventDefault(); focus(0); }
      else if (event.key === 'End') { event.preventDefault(); focus(-1); }
      else if (event.key === 'Escape') {
        // Stopped here, or Escape would also close the dialog the menu is in.
        event.preventDefault();
        event.stopPropagation();
        details.open = false;
        /** @type {HTMLElement|null} */ (details.querySelector('summary'))?.focus();
      } else if (event.key === 'Tab') {
        details.open = false;
      } else if (event.key === ' ' && at >= 0 && items[at].matches('a')) {
        // A menu item takes Space as well as Enter; a link on its own does not.
        event.preventDefault();
        items[at].click();
      }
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
      const node = target(event);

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
      const name = key.split('/').pop() ?? key;
      if (!confirm(`Delete ${key}? This cannot be undone.`)) return;

      /** @type {Response|undefined} */
      let res;
      try {
        res = await fetch(`/api/media/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' });
      } catch {}
      if (!res?.ok) {
        const data = await res?.json().catch(() => ({}));
        say(`${name} was not deleted: ${data?.error || (res ? res.status : 'the request failed')}`, true);
        return;
      }

      // Where the focus goes once the row it was in is gone: the next file
      // still shown, or the one before it, or the search box when there are
      // none left.
      const box = /** @type {HTMLElement|null} */ (remove.closest('.media-gallery-cell, tr'));
      const boxes = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('.media-gallery-cell, tbody tr')]).filter((b) => !b.hidden);
      const at = box ? boxes.indexOf(box) : -1;
      const next = boxes[at + 1] ?? boxes[at - 1];

      box?.remove();
      removed?.(key);
      say(`Deleted ${name}.`, false);

      const focus =
        /** @type {HTMLElement|null} */ (next?.querySelector('.media-gallery-tile, .media-gallery-check, td a[href]') ?? null) ??
        /** @type {HTMLElement|null} */ (root.closest('.media-gallery-card')?.querySelector('[data-search], input[type="search"]') ?? null);
      focus?.focus();
    },
    { signal },
  );
}

/**
 * Plays an audio sample from the ▶ on its tile.
 *
 * The tile is a link on the library page and a toggle in a field's gallery, so
 * a player inside it would choose the file rather than play it. The native
 * player sits beside the tile instead, and in the grid it made a row of its
 * own under every card — which, at a tile's width, was a play button and
 * nothing else. With script that player is hidden and this button drives it;
 * without, the button is hidden and the player is still there.
 *
 * One sample plays at a time, the list view's players included, and the
 * button follows the player rather than the other way round, so a sample that
 * ends, fails or is paused elsewhere puts the ▶ back.
 *
 * @param {HTMLElement} root
 * @param {AbortSignal} signal
 */
export function wireTilePlayers(root, signal) {
  const audioIn = (/** @type {Element|null} */ cell) =>
    /** @type {HTMLAudioElement|null} */ (cell?.querySelector('audio.media-gallery-audio') ?? null);

  const show = (/** @type {HTMLAudioElement} */ audio) => {
    const button = audio.parentElement?.querySelector('.media-tile-play');
    if (!button) return;
    const playing = !audio.paused && !audio.ended;
    button.toggleAttribute('data-playing', playing);
    button.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'} ${audio.getAttribute('aria-label') ?? ''}`.trim());
  };

  root.addEventListener(
    'click',
    (event) => {
      const button = target(event).closest('.media-tile-play');
      if (!button) return;
      const audio = audioIn(button.parentElement);
      if (!audio) return;
      if (audio.paused) audio.play().catch(() => show(audio));
      else audio.pause();
    },
    { signal },
  );

  // Media events do not bubble, so they are heard on the way down.
  const heard = (/** @type {Event} */ event) => {
    const audio = /** @type {HTMLElement} */ (event.target);
    if (!(audio instanceof HTMLAudioElement)) return;
    if (event.type === 'play') {
      for (const other of root.querySelectorAll('audio')) if (other !== audio) other.pause();
    }
    show(audio);
  };
  for (const type of ['play', 'pause', 'ended', 'error']) {
    root.addEventListener(type, heard, { signal, capture: true });
  }
}
