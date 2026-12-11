/**
 * Interactive Room Availability Area Map (Leaflet + OpenStreetMap)
 * Displays aggregated room/flatmate availability across neighborhoods
 * without exposing personal PII or violating wing isolation.
 */

(function () {
  function esc(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatCurrency(val) {
    if (val === null || val === undefined || isNaN(val)) return 'N/A';
    return '₹' + Math.round(Number(val)).toLocaleString('en-IN');
  }

  class RoomAreaMap {
    constructor(options) {
      this.mapElementId = options.mapElementId;
      this.listElementId = options.listElementId;
      this.summaryElementId = options.summaryElementId;
      this.onAreaSelect = options.onAreaSelect || null;
      this.map = null;
      this.markersLayer = null;
      this.markersByKey = new Map();
      this.areas = [];
      this.wingScope = 'all';
    }

    initMap() {
      const mapEl = document.getElementById(this.mapElementId);
      if (!mapEl || typeof L === 'undefined') return false;

      if (this.map) {
        this.map.invalidateSize();
        return true;
      }

      // Default center: Shirpur campus hub
      this.map = L.map(this.mapElementId, {
        center: [21.3489, 74.8812],
        zoom: 13,
        scrollWheelZoom: false
      });

      const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18
      });

      tileLayer.on('tileerror', () => {
        mapEl.classList.add('map-tiles-fallback');
      });

      tileLayer.addTo(this.map);
      this.markersLayer = L.layerGroup().addTo(this.map);
      return true;
    }

    async refresh(filters = {}) {
      const listEl = document.getElementById(this.listElementId);
      const summaryEl = document.getElementById(this.summaryElementId);

      try {
        const res = await window.api.roommates.getMapAreas(filters);
        this.areas = res.areas || [];
        this.wingScope = res.wingScope || 'all';

        if (summaryEl) {
          const total = res.totalAvailable || 0;
          const areaCount = this.areas.length;
          summaryEl.textContent = `${total} room${total === 1 ? '' : 's'} available across ${areaCount} area${areaCount === 1 ? '' : 's'}`;
        }

        this.renderMarkers();
        this.renderAreaList(listEl);
      } catch (err) {
        if (summaryEl) {
          summaryEl.textContent = err.status === 403 ? 'Restricted wing' : 'Map unavailable';
        }
        if (listEl) {
          listEl.innerHTML = `
            <div class="area-list-empty">
              <p>${esc(err.message || 'Could not load room availability areas.')}</p>
            </div>
          `;
        }
      }
    }

    renderMarkers() {
      if (!this.initMap() || !this.markersLayer) return;

      this.markersLayer.clearLayers();
      this.markersByKey.clear();

      if (this.areas.length === 0) {
        this.map.setView([21.3489, 74.8812], 13);
        return;
      }

      const bounds = [];

      this.areas.forEach((areaObj, index) => {
        const key = `${areaObj.city}-${areaObj.area}-${index}`;
        const pinClass =
          this.wingScope === 'female'
            ? 'pin-girls'
            : this.wingScope === 'male'
              ? 'pin-boys'
              : 'pin-all';

        const icon = L.divIcon({
          className: 'rf-map-div-icon',
          html: `
            <div class="rf-area-pin ${pinClass}">
              <span class="rf-pin-count">${areaObj.available_count}</span>
              <span class="rf-pin-label">${esc(areaObj.area)}</span>
            </div>
          `,
          iconSize: [130, 34],
          iconAnchor: [65, 17]
        });

        const rentText =
          areaObj.min_rent !== null && areaObj.max_rent !== null
            ? `${formatCurrency(areaObj.min_rent)} – ${formatCurrency(areaObj.max_rent)} / mo`
            : 'Budget varies';

        let wingBadges = '';
        if (this.wingScope === 'all') {
          if (areaObj.girls_count > 0) {
            wingBadges += `<span class="map-wing-pill girls">🌸 ${areaObj.girls_count} Girls</span>`;
          }
          if (areaObj.boys_count > 0) {
            wingBadges += `<span class="map-wing-pill boys">⚡ ${areaObj.boys_count} Boys</span>`;
          }
        } else if (this.wingScope === 'female') {
          wingBadges = `<span class="map-wing-pill girls">🌸 ${areaObj.available_count} Girls Safe Wing</span>`;
        } else {
          wingBadges = `<span class="map-wing-pill boys">⚡ ${areaObj.available_count} Boys Living Wing</span>`;
        }

        const campusesText =
          areaObj.campuses && areaObj.campuses.length > 0
            ? `<div class="map-popup-meta">🎓 ${esc(areaObj.campuses.join(', '))}</div>`
            : '';

        const popupNode = document.createElement('div');
        popupNode.className = 'rf-map-popup';
        popupNode.innerHTML = `
          <div class="map-popup-title">📍 ${esc(areaObj.area)}</div>
          <div class="map-popup-city">${esc(areaObj.city)} • <strong>${areaObj.available_count} available</strong></div>
          <div class="map-popup-rent">💰 ${rentText}</div>
          <div class="map-popup-wings">${wingBadges}</div>
          ${campusesText}
          <button type="button" class="btn btn-primary btn-sm map-popup-action" style="width: 100%; margin-top: 0.6rem;">
            Show Rooms in Area →
          </button>
        `;

        const actionBtn = popupNode.querySelector('.map-popup-action');
        if (actionBtn) {
          actionBtn.addEventListener('click', () => {
            this.handleSelectArea(areaObj);
          });
        }

        const marker = L.marker([areaObj.lat, areaObj.lng], { icon })
          .bindPopup(popupNode, { maxWidth: 260 });

        marker.addTo(this.markersLayer);
        this.markersByKey.set(key, { marker, areaObj });
        bounds.push([areaObj.lat, areaObj.lng]);
      });

      if (bounds.length === 1) {
        this.map.setView(bounds[0], 14);
      } else if (bounds.length > 1) {
        this.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
      }
    }

    renderAreaList(listEl) {
      if (!listEl) return;

      if (this.areas.length === 0) {
        listEl.innerHTML = `
          <div class="area-list-empty">
            <p>No areas match your current filters. Try clearing filters to view all available areas.</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = this.areas
        .map((a, idx) => {
          const key = `${a.city}-${a.area}-${idx}`;
          const rentRange =
            a.min_rent !== null && a.max_rent !== null
              ? `${formatCurrency(a.min_rent)} – ${formatCurrency(a.max_rent)}`
              : 'Flexible rent';

          return `
            <div class="area-list-item" data-area-key="${esc(key)}" data-search-query="${esc(a.search_query)}">
              <div class="area-item-top">
                <div>
                  <div class="area-item-name">📍 ${esc(a.area)}</div>
                  <div class="area-item-city">${esc(a.city)}</div>
                </div>
                <span class="area-count-badge">${a.available_count} ${a.available_count === 1 ? 'Room' : 'Rooms'}</span>
              </div>
              <div class="area-item-rent">💰 ${rentRange}/mo</div>
              <div class="area-item-actions">
                <button type="button" class="area-focus-btn" data-key="${esc(key)}">Locate on Map</button>
                <button type="button" class="area-filter-btn" data-idx="${idx}">View Rooms →</button>
              </div>
            </div>
          `;
        })
        .join('');

      listEl.querySelectorAll('.area-focus-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const entry = this.markersByKey.get(btn.dataset.key);
          if (entry && this.map) {
            this.map.setView([entry.areaObj.lat, entry.areaObj.lng], 15, { animate: true });
            entry.marker.openPopup();
          }
        });
      });

      listEl.querySelectorAll('.area-filter-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const areaObj = this.areas[parseInt(btn.dataset.idx, 10)];
          if (areaObj) this.handleSelectArea(areaObj);
        });
      });

      listEl.querySelectorAll('.area-list-item').forEach((card) => {
        card.addEventListener('click', () => {
          const entry = this.markersByKey.get(card.dataset.areaKey);
          if (entry && this.map) {
            this.map.setView([entry.areaObj.lat, entry.areaObj.lng], 15, { animate: true });
            entry.marker.openPopup();
          }
        });
      });
    }

    handleSelectArea(areaObj) {
      if (typeof this.onAreaSelect === 'function') {
        this.onAreaSelect(areaObj);
      } else {
        window.location.href = `/find-roommates.html?location=${encodeURIComponent(areaObj.search_query)}`;
      }
    }

    invalidateSize() {
      if (this.map) {
        setTimeout(() => this.map.invalidateSize(), 150);
      }
    }
  }

  window.RoomAreaMap = RoomAreaMap;
})();
