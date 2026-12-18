/* ==========================================================================
   My Movie Shelf — js/settings.js
   Wires up settings.html: API key save/test/remove, backup export/import
   (merge or replace), clear-all confirmation, and live list counts.
   No alert(), confirm() or prompt() — messages are in-page or toasts.
   ========================================================================== */
(function () {
  'use strict';

  var storage = window.MovieStorage;
  var api = window.MovieAPI;

  var els = {};
  var pendingImport = null;
  var toastTimer = null;

  function byId(id) {
    return document.getElementById(id);
  }

  function init() {
    if (!storage || !api) return;

    els.keyForm = byId('key-form');
    els.keyInput = byId('api-key');
    els.testKey = byId('test-key');
    els.removeKey = byId('remove-key');
    els.keyStatus = byId('key-status');
    els.keyMessage = byId('key-message');

    els.exportBtn = byId('export-data');
    els.importInput = byId('import-file');
    els.importPreview = byId('import-preview');
    els.importFileName = byId('import-file-name');
    els.confirmImport = byId('confirm-import');
    els.cancelImport = byId('cancel-import');
    els.dataMessage = byId('data-message');

    els.clearAllBtn = byId('clear-all');
    els.clearConfirm = byId('clear-confirm');
    els.confirmClear = byId('confirm-clear');
    els.cancelClear = byId('cancel-clear');

    els.toastRegion = byId('toast-region');

    bindKeySection();
    bindDataSection();
    renderKeyStatus();
    renderSummary();
  }

  /* ------------------------------------------------------------------
     Shared UI helpers
     ------------------------------------------------------------------ */

  function showMessage(element, text, type) {
    if (!element) return;
    element.textContent = text;
    element.className = 'notice' + (type ? ' notice--' + type : '');
    element.hidden = false;
  }

  function clearMessage(element) {
    if (!element) return;
    element.textContent = '';
    element.hidden = true;
  }

  function toast(message) {
    if (!els.toastRegion) return;
    els.toastRegion.textContent = message;
    els.toastRegion.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toastRegion.classList.remove('is-visible');
    }, 3200);
  }

  function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      button.dataset.label = button.textContent;
      button.textContent = label || 'Working\u2026';
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    } else {
      if (button.dataset.label) button.textContent = button.dataset.label;
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }

  /* ------------------------------------------------------------------
     API key section
     ------------------------------------------------------------------ */

  function bindKeySection() {
    if (els.keyForm) {
      els.keyForm.addEventListener('submit', function (event) {
        event.preventDefault();
        saveKey();
      });
    }
    if (els.testKey) els.testKey.addEventListener('click', testKey);
    if (els.removeKey) els.removeKey.addEventListener('click', removeKey);
  }

  function renderKeyStatus() {
    var saved = storage.hasApiKey();
    if (els.keyStatus) {
      els.keyStatus.textContent = saved
        ? 'A key is saved in this browser.'
        : 'No key saved yet.';
      els.keyStatus.classList.toggle('is-saved', saved);
    }
    if (els.removeKey) els.removeKey.disabled = !saved;
  }

  function saveKey() {
    var value = els.keyInput.value.trim();
    if (!value) {
      showMessage(els.keyMessage, 'Paste a TMDB API key before saving.', 'error');
      els.keyInput.focus();
      return;
    }

    if (!storage.setApiKey(value)) {
      showMessage(els.keyMessage, 'The key could not be saved. This browser may be blocking localStorage.', 'error');
      return;
    }

    els.keyInput.value = '';
    renderKeyStatus();
    showMessage(els.keyMessage, 'Key saved in this browser. Use "Test key" to check it with TMDB.', 'success');
    toast('API key saved');
  }

  async function testKey() {
    var typed = els.keyInput.value.trim();
    var key = typed || storage.getApiKey();

    if (!key) {
      showMessage(els.keyMessage, 'Enter a key or save one first.', 'error');
      els.keyInput.focus();
      return;
    }

    setBusy(els.testKey, true, 'Testing\u2026');
    clearMessage(els.keyMessage);

    try {
      var result = await api.testKey(key);
      if (result.ok) {
        var unsaved = typed && typed !== storage.getApiKey();
        showMessage(
          els.keyMessage,
          'TMDB accepted the key.' + (unsaved ? ' This key works but is not saved yet.' : ''),
          'success'
        );
      } else {
        showMessage(els.keyMessage, result.message, 'error');
      }
    } catch (err) {
      showMessage(els.keyMessage, 'Could not test the key right now. Try again.', 'error');
    } finally {
      setBusy(els.testKey, false);
    }
  }

  function removeKey() {
    if (!storage.hasApiKey()) {
      showMessage(els.keyMessage, 'There is no saved key to remove.', 'info');
      return;
    }

    storage.removeApiKey();
    els.keyInput.value = '';
    renderKeyStatus();
    showMessage(els.keyMessage, 'The key was removed from this browser.', 'success');
    toast('API key removed');
  }

  /* ------------------------------------------------------------------
     Data section
     ------------------------------------------------------------------ */

  function bindDataSection() {
    if (els.exportBtn) els.exportBtn.addEventListener('click', exportBackup);
    if (els.importInput) els.importInput.addEventListener('change', previewImport);
    if (els.confirmImport) els.confirmImport.addEventListener('click', runImport);
    if (els.cancelImport) els.cancelImport.addEventListener('click', cancelImport);
    if (els.clearAllBtn) els.clearAllBtn.addEventListener('click', openClearConfirm);
    if (els.confirmClear) els.confirmClear.addEventListener('click', clearAll);
    if (els.cancelClear) els.cancelClear.addEventListener('click', closeClearConfirm);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && els.clearConfirm && !els.clearConfirm.hidden) {
        closeClearConfirm();
      }
    });
  }

  function renderSummary() {
    var totals = storage.counts();
    var values = {
      total: totals.total,
      wishlist: totals.wishlist,
      watched: totals.watched,
      favourites: totals.favourites
    };

    Object.keys(values).forEach(function (name) {
      var nodes = document.querySelectorAll('[data-count="' + name + '"]');
      for (var i = 0; i < nodes.length; i += 1) {
        nodes[i].textContent = String(values[name]);
      }
    });
  }

  function exportBackup() {
    try {
      var json = storage.exportJSON();
      var blob = new Blob([json], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      var stamp = new Date().toISOString().slice(0, 10);

      link.href = url;
      link.download = 'my-movie-shelf-' + stamp + '.json';
      document.body.appendChild(link);
      link.click();
      link.remove();

      var total = storage.counts().total;
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1500);

      showMessage(els.dataMessage, 'Backup downloaded with ' + total + (total === 1 ? ' movie.' : ' movies.'), 'success');
      toast('Backup exported');
    } catch (err) {
      showMessage(els.dataMessage, 'The backup could not be created in this browser.', 'error');
    }
  }

  function readFile(file) {
    if (typeof file.text === 'function') return file.text();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || ''));
      };
      reader.onerror = function () {
        reject(reader.error || new Error('Could not read the file.'));
      };
      reader.readAsText(file);
    });
  }

  async function previewImport() {
    resetImport();
    clearMessage(els.dataMessage);

    var file = els.importInput.files && els.importInput.files[0];
    if (!file) return;

    var text;
    try {
      text = await readFile(file);
    } catch (err) {
      showMessage(els.dataMessage, 'The file could not be read.', 'error');
      els.importInput.value = '';
      return;
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      showMessage(els.dataMessage, 'That file is not valid JSON.', 'error');
      els.importInput.value = '';
      return;
    }

    var list = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.movies) ? parsed.movies : null);

    if (!list) {
      showMessage(els.dataMessage, 'That does not look like a My Movie Shelf backup.', 'error');
      els.importInput.value = '';
      return;
    }

    var valid = list.filter(function (movie) {
      return !!storage.normalizeMovie(movie);
    });

    if (!valid.length) {
      showMessage(els.dataMessage, 'No valid movies were found in that file.', 'error');
      els.importInput.value = '';
      return;
    }

    pendingImport = parsed;
    if (els.importFileName) {
      els.importFileName.textContent = file.name + ' \u2014 ' + valid.length + (valid.length === 1 ? ' movie' : ' movies');
    }
    if (els.importPreview) els.importPreview.hidden = false;
    showMessage(els.dataMessage, 'Choose merge or replace, then press Import.', 'info');
  }

  function runImport() {
    if (!pendingImport) return;

    var modeInput = document.querySelector('input[name="import-mode"]:checked');
    var mode = modeInput ? modeInput.value : 'merge';
    var result = storage.importJSON(pendingImport, mode);

    if (!result.ok) {
      showMessage(els.dataMessage, result.message, 'error');
      return;
    }

    var message = mode === 'replace'
      ? 'Replaced the shelf with ' + result.added + (result.added === 1 ? ' movie.' : ' movies.')
      : 'Imported ' + result.added + ' new and updated ' + result.updated +
        ' existing ' + (result.updated === 1 ? 'movie' : 'movies') + '. ' +
        result.total + ' on the shelf.';

    resetImport();
    els.importInput.value = '';
    renderSummary();
    showMessage(els.dataMessage, message, 'success');
    toast('Import complete');
  }

  function cancelImport() {
    resetImport();
    els.importInput.value = '';
    clearMessage(els.dataMessage);
  }

  function resetImport() {
    pendingImport = null;
    if (els.importPreview) els.importPreview.hidden = true;
    if (els.importFileName) els.importFileName.textContent = '';
  }

  function openClearConfirm() {
    if (!els.clearConfirm) return;
    els.clearConfirm.hidden = false;
    els.clearAllBtn.setAttribute('aria-expanded', 'true');
    if (els.cancelClear) els.cancelClear.focus();
  }

  function closeClearConfirm() {
    if (!els.clearConfirm) return;
    els.clearConfirm.hidden = true;
    if (els.clearAllBtn) {
      els.clearAllBtn.setAttribute('aria-expanded', 'false');
      els.clearAllBtn.focus();
    }
  }

  function clearAll() {
    var cleared = storage.clearAll();
    closeClearConfirm();

    if (!cleared) {
      showMessage(els.dataMessage, 'The shelf could not be cleared. This browser may be blocking localStorage.', 'error');
      return;
    }

    renderSummary();
    showMessage(els.dataMessage, 'All movies have been removed from this browser.', 'success');
    toast('Shelf cleared');
  }

  /* ------------------------------------------------------------------
     Start
     ------------------------------------------------------------------ */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
