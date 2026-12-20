// Scan history management — renders saved LocalStorage scans, filters, and clears history

(function () {
  const HISTORY_KEY = 'ecosort_scan_history';
  const LAST_SCAN_KEY = 'ecosort_last_scan';

  const CATEGORY_CLASS = {
    Recyclable: 'category-recyclable',
    Biodegradable: 'category-biodegradable',
    'Non-recyclable': 'category-non-recyclable',
    Uncertain: 'category-uncertain'
  };

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory(list) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }

  function clearAllHistory() {
    try {
      localStorage.removeItem(HISTORY_KEY);
      sessionStorage.removeItem(LAST_SCAN_KEY);
    } catch {
      // Ignore storage unavailability
    }
  }

  function formatTimestamp(isoString) {
    if (!isoString) return 'Saved scan';
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return 'Saved scan';
    return dt.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const clearBtn = document.getElementById('clear-history-btn');
    const confirmBar = document.getElementById('clear-confirm-bar');
    const cancelClearBtn = document.getElementById('cancel-clear-btn');
    const confirmClearBtn = document.getElementById('confirm-clear-btn');

    const statTotal = document.getElementById('stat-total');
    const statRecyclable = document.getElementById('stat-recyclable');
    const statBiodegradable = document.getElementById('stat-biodegradable');
    const statOther = document.getElementById('stat-other');

    const filtersContainer = document.getElementById('history-filters');
    const filterButtons = Array.from(document.querySelectorAll('.filter-pill'));

    const emptyCard = document.getElementById('history-empty');
    const emptyTitle = document.getElementById('history-empty-title');
    const emptyDesc = document.getElementById('history-empty-desc');
    const scanCta = document.getElementById('history-scan-cta');
    const resetFilterBtn = document.getElementById('reset-filter-btn');
    const historyList = document.getElementById('history-list');

    if (!historyList || !emptyCard) return;

    let activeFilter = 'All';

    function updateStats(items) {
      let recyclable = 0;
      let biodegradable = 0;
      let other = 0;

      items.forEach((item) => {
        if (item.category === 'Recyclable') recyclable += 1;
        else if (item.category === 'Biodegradable') biodegradable += 1;
        else other += 1;
      });

      statTotal.textContent = String(items.length);
      statRecyclable.textContent = String(recyclable);
      statBiodegradable.textContent = String(biodegradable);
      statOther.textContent = String(other);
    }

    function openResult(record) {
      try {
        sessionStorage.setItem(LAST_SCAN_KEY, JSON.stringify(record));
      } catch {
        // Ignore quota limits
      }
      const url = record.id
        ? `results.html?id=${encodeURIComponent(record.id)}`
        : 'results.html';
      window.location.href = url;
    }

    function removeEntry(indexToRemove) {
      const items = loadHistory();
      const filteredOut = items.filter((_, idx) => idx !== indexToRemove);
      saveHistory(filteredOut);
      render();
    }

    function createHistoryCard(item, originalIndex) {
      const card = document.createElement('article');
      card.className = 'history-card';

      // Thumbnail
      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'history-thumb';
      if (item.imagePreview) {
        const img = document.createElement('img');
        img.src = item.imagePreview;
        img.alt = item.wasteItem || 'Scanned waste item';
        img.loading = 'lazy';
        thumbWrap.appendChild(img);
      } else {
        const placeholder = document.createElement('div');
        placeholder.className = 'history-thumb-placeholder';
        placeholder.textContent = 'No Preview';
        thumbWrap.appendChild(placeholder);
      }

      // Body
      const body = document.createElement('div');
      body.className = 'history-card-body';

      const topRow = document.createElement('div');
      topRow.className = 'history-card-top';

      const badge = document.createElement('span');
      const catClass = CATEGORY_CLASS[item.category] || 'category-uncertain';
      badge.className = `result-category-badge ${catClass}`;
      badge.textContent = item.category || 'Uncertain';
      topRow.appendChild(badge);

      if (item.isHazardous) {
        const hazardTag = document.createElement('span');
        hazardTag.className = 'hazard-chip';
        hazardTag.textContent = 'Hazardous';
        topRow.appendChild(hazardTag);
      }

      const conf = document.createElement('span');
      conf.className = 'history-confidence mono';
      conf.textContent = `${item.confidence ?? 0}%`;
      topRow.appendChild(conf);

      const title = document.createElement('h2');
      title.className = 'history-item-title';
      title.textContent = item.wasteItem || 'Unclear item';

      const meta = document.createElement('p');
      meta.className = 'history-item-meta';
      const materialText = item.material || 'Material not identified';
      meta.textContent = `${materialText} · ${formatTimestamp(item.analyzedAt)}`;

      const instructionPreview = document.createElement('p');
      instructionPreview.className = 'history-item-tip';
      const firstTip = Array.isArray(item.disposalInstructions) && item.disposalInstructions[0]
        ? item.disposalInstructions[0]
        : item.explanation || '';
      instructionPreview.textContent = firstTip;

      const actions = document.createElement('div');
      actions.className = 'history-card-actions';

      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn btn-primary';
      viewBtn.textContent = 'View Guidance';
      viewBtn.addEventListener('click', () => openResult(item));

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-secondary';
      deleteBtn.textContent = 'Remove';
      deleteBtn.setAttribute('aria-label', `Remove ${item.wasteItem || 'scan'} from history`);
      deleteBtn.addEventListener('click', () => removeEntry(originalIndex));

      actions.appendChild(viewBtn);
      actions.appendChild(deleteBtn);

      body.appendChild(topRow);
      body.appendChild(title);
      body.appendChild(meta);
      body.appendChild(instructionPreview);
      body.appendChild(actions);

      card.appendChild(thumbWrap);
      card.appendChild(body);
      return card;
    }

    function render() {
      const items = loadHistory();
      updateStats(items);

      clearBtn.disabled = items.length === 0;
      filtersContainer.hidden = items.length === 0;
      if (items.length === 0) {
        confirmBar.hidden = true;
      }

      const indexedItems = items.map((item, idx) => ({ item, idx }));
      const visibleItems = activeFilter === 'All'
        ? indexedItems
        : indexedItems.filter(({ item }) => item.category === activeFilter);

      historyList.innerHTML = '';

      if (items.length === 0) {
        historyList.hidden = true;
        emptyCard.hidden = false;
        emptyTitle.textContent = 'No Scan History Yet';
        emptyDesc.textContent = 'Scan a waste photograph to start building your personal disposal log and recycling history.';
        scanCta.hidden = false;
        resetFilterBtn.hidden = true;
        return;
      }

      if (visibleItems.length === 0) {
        historyList.hidden = true;
        emptyCard.hidden = false;
        emptyTitle.textContent = `No ${activeFilter} Scans Found`;
        emptyDesc.textContent = 'Try another category filter or scan a new waste item.';
        scanCta.hidden = true;
        resetFilterBtn.hidden = false;
        return;
      }

      emptyCard.hidden = true;
      historyList.hidden = false;
      visibleItems.forEach(({ item, idx }) => {
        historyList.appendChild(createHistoryCard(item, idx));
      });
    }

    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.getAttribute('data-filter') || 'All';
        filterButtons.forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        render();
      });
    });

    resetFilterBtn.addEventListener('click', () => {
      activeFilter = 'All';
      filterButtons.forEach((b) => {
        b.classList.toggle('is-active', b.getAttribute('data-filter') === 'All');
      });
      render();
    });

    clearBtn.addEventListener('click', () => {
      if (loadHistory().length === 0) return;
      confirmBar.hidden = false;
    });

    cancelClearBtn.addEventListener('click', () => {
      confirmBar.hidden = true;
    });

    confirmClearBtn.addEventListener('click', () => {
      clearAllHistory();
      confirmBar.hidden = true;
      activeFilter = 'All';
      filterButtons.forEach((b) => {
        b.classList.toggle('is-active', b.getAttribute('data-filter') === 'All');
      });
      render();
    });

    render();
  });
})();
