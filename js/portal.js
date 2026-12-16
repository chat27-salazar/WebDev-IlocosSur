/**
 * Ilocos Sur Tourism Portal — Live Database-Driven Frontend Controller
 * Connects index.html directly to backend/public_api.php (MySQL 3NF schema).
 */
(function () {
    'use strict';

    const API_BASE = '../backend/api/public_api.php';

    const state = {
        categories: [],
        destinations: [],
        hotels: [],
        tourPackages: [],
        announcements: [],
        activeCategory: 'all',
        searchQuery: '',
        selectedDestId: null,
        activePackage: null,
    };

    const escapeHtml = (str) => {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : String(str);
        return div.innerHTML;
    };

    const formatFee = (fee) => {
        const num = parseFloat(fee || 0);
        return num <= 0 ? 'Free' : `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
    };

    const formatPeso = (val) => `₱${parseFloat(val || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

    const STAR_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#D97706" stroke="none" style="vertical-align:-2px;"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
    const PIN_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';

    const starsHtml = (rating) => {
        const full = Math.max(1, Math.min(5, Math.round(parseFloat(rating || 5))));
        const filled = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#F59E0B" stroke="none"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
        const empty = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#D1D5DB" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
        return `<span style="display:inline-flex;gap:2px;align-items:center;">${filled.repeat(full)}${empty.repeat(5 - full)}</span>`;
    };

    // =========================================================================
    // 1. Bootstrap Live Data from MySQL
    // =========================================================================
    async function loadPortalData() {
        try {
            const res = await fetch(`${API_BASE}?action=bootstrap`);
            const data = await res.json();
            if (!res.ok || data.status !== 'success') {
                throw new Error(data.message || 'Failed to load portal data.');
            }

            state.categories = data.categories || [];
            state.destinations = data.destinations || [];
            state.hotels = data.hotels || [];
            state.tourPackages = data.tour_packages || [];
            state.announcements = data.announcements || [];

            const destCountEl = document.getElementById('stat-dest-count');
            if (destCountEl && state.destinations.length > 0) {
                destCountEl.textContent = `${state.destinations.length}+`;
            }

            renderAnnouncements();
            renderFilterBar();
            renderDestinationGrid();
            renderInteractiveMap();
            renderTourRoute();
        } catch (err) {
            console.error('Portal load error:', err);
            const grid = document.getElementById('destination-grid');
            if (grid) {
                grid.innerHTML = `<div class="api-banner-error">Unable to load live destinations from MySQL. Ensure PHP/Apache and MySQL are running and <code>ilocos_sur_db.sql</code> is imported.<br><small>${escapeHtml(err.message)}</small></div>`;
            }
        }
    }

    // =========================================================================
    // 2. Live Announcements Banner
    // =========================================================================
    function renderAnnouncements() {
        const bar = document.getElementById('announcements-bar');
        const inner = document.getElementById('announcements-inner');
        if (!bar || !inner) return;

        if (!state.announcements.length) {
            bar.style.display = 'none';
            return;
        }
        bar.style.display = 'block';
        inner.innerHTML = state.announcements.map((a) => `
            <div class="announcement-item">
                <span class="announcement-badge type-${escapeHtml(a.type.toLowerCase())}">${escapeHtml(a.type)}</span>
                <strong>${escapeHtml(a.title)}:</strong>
                <span>${escapeHtml(a.message)}</span>
            </div>
        `).join('');
    }

    // =========================================================================
    // 3. Destinations Filter Bar & Grid
    // =========================================================================
    function renderFilterBar() {
        const bar = document.getElementById('filter-bar');
        if (!bar) return;

        const chips = [
            `<div class="filter-chip ${state.activeCategory === 'all' ? 'active' : ''}" data-filter="all">All</div>`,
            ...state.categories.map((c) => `
                <div class="filter-chip ${state.activeCategory === c.slug ? 'active' : ''}" data-filter="${escapeHtml(c.slug)}">
                    ${escapeHtml(c.name)}
                </div>
            `),
        ];
        bar.innerHTML = chips.join('');

        bar.querySelectorAll('.filter-chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                state.activeCategory = chip.dataset.filter;
                renderFilterBar();
                renderDestinationGrid();
            });
        });
    }

    function renderDestinationGrid() {
        const grid = document.getElementById('destination-grid');
        const noRes = document.getElementById('no-results-msg');
        if (!grid) return;

        const q = state.searchQuery.trim().toLowerCase();
        const filtered = state.destinations.filter((d) => {
            const matchCat = state.activeCategory === 'all' || d.category_slug === state.activeCategory;
            const matchSearch = !q
                || d.name.toLowerCase().includes(q)
                || d.municipality.toLowerCase().includes(q)
                || d.short_description.toLowerCase().includes(q);
            return matchCat && matchSearch;
        });

        if (!filtered.length) {
            grid.innerHTML = '';
            if (noRes) noRes.style.display = 'block';
            return;
        }

        if (noRes) noRes.style.display = 'none';
        grid.innerHTML = filtered.map((d) => `
            <div class="grid-card destination-grid-card" data-category="${escapeHtml(d.category_slug)}">
                <div class="grid-card-img">
                    <img src="${escapeHtml(d.image_url)}" onerror="this.src='https://placehold.co/400x300?text=Ilocos+Sur'" alt="${escapeHtml(d.name)}" />
                    <div class="badge grid-card-badge" style="background: ${escapeHtml(d.color_hex)};">${escapeHtml(d.badge_label)}</div>
                </div>
                <div class="grid-card-content">
                    <div class="grid-card-meta-row">
                        <span class="grid-card-rating">${STAR_SVG} ${escapeHtml(d.avg_rating)} (${escapeHtml(d.review_count)})</span>
                        <span>${PIN_SVG} ${escapeHtml(d.municipality)}</span>
                        <span class="grid-card-fee">${formatFee(d.entrance_fee)}</span>
                    </div>
                    <h3 class="grid-card-title">${escapeHtml(d.name)}</h3>
                    <p class="grid-card-desc">${escapeHtml(d.short_description)}</p>
                    <button class="btn-primary grid-card-btn" data-dest-id="${d.destination_id}">Find on Map</button>
                </div>
            </div>
        `).join('');

        grid.querySelectorAll('[data-dest-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const destId = parseInt(btn.getAttribute('data-dest-id'), 10);
                document.querySelector('.map-section')?.scrollIntoView({ behavior: 'smooth' });
                selectMapDestination(destId, true);
            });
        });
    }

    // =========================================================================
    // 4. Interactive Map (Dynamic Markers + Sidebar + Vehicle Animation)
    // =========================================================================
    function renderInteractiveMap() {
        const sidebar = document.getElementById('destinations-container');
        const markersWrap = document.getElementById('map-markers-layer');
        const legend = document.getElementById('map-legend');
        if (!sidebar || !markersWrap) return;

        sidebar.innerHTML = `<div class="destinations-sidebar-header">All Destinations (${state.destinations.length})</div>`
            + state.destinations.map((d, i) => `
                <div class="destination-card ${i === 0 ? 'active' : ''}" data-dest-id="${d.destination_id}">
                    <div class="dest-icon-bg" style="background: ${escapeHtml(d.color_hex)};"></div>
                    <div class="dest-info-col">
                        <div class="dest-title">${escapeHtml(d.name)}</div>
                        <div class="dest-meta-wrap">${PIN_SVG} ${parseFloat(d.distance_km)} km · ${escapeHtml(d.municipality)}</div>
                    </div>
                </div>
            `).join('');

        markersWrap.innerHTML = state.destinations.map((d, i) => `
            <div class="map-marker-dot ${i === 0 ? 'active' : ''}"
                 data-dest-id="${d.destination_id}"
                 style="left: ${parseFloat(d.map_x_percent)}%; top: ${parseFloat(d.map_y_percent)}%; background: ${escapeHtml(d.color_hex)};"
                 title="${escapeHtml(d.name)}">
                <span class="map-marker-tooltip">${escapeHtml(d.name)}</span>
            </div>
        `).join('');

        if (legend && state.categories.length) {
            legend.innerHTML = state.categories.map((c) => `
                <div class="legend-item">
                    <div class="legend-color" style="background: ${escapeHtml(c.color_hex)};"></div>
                    ${escapeHtml(c.badge_label)}
                </div>
            `).join('');
        }

        sidebar.querySelectorAll('.destination-card').forEach((card) => {
            card.addEventListener('click', () => selectMapDestination(parseInt(card.dataset.destId, 10), true));
        });
        markersWrap.querySelectorAll('.map-marker-dot').forEach((dot) => {
            dot.addEventListener('click', () => selectMapDestination(parseInt(dot.dataset.destId, 10), true));
        });

        if (state.destinations.length > 0) {
            selectMapDestination(state.destinations[0].destination_id, false);
        }
    }

    function selectMapDestination(destId, animate) {
        const dest = state.destinations.find((d) => parseInt(d.destination_id, 10) === parseInt(destId, 10));
        if (!dest) return;
        state.selectedDestId = dest.destination_id;

        document.querySelectorAll('.destination-card').forEach((c) => {
            c.classList.toggle('active', parseInt(c.dataset.destId, 10) === parseInt(destId, 10));
        });
        document.querySelectorAll('.map-marker-dot').forEach((m) => {
            m.classList.toggle('active', parseInt(m.dataset.destId, 10) === parseInt(destId, 10));
        });

        const vehicle = document.getElementById('tour-vehicle');
        const pulse = document.getElementById('vehicle-pulse');
        if (vehicle) {
            vehicle.style.left = `${parseFloat(dest.map_x_percent)}%`;
            vehicle.style.top = `${parseFloat(dest.map_y_percent)}%`;
            if (animate && pulse) {
                pulse.classList.add('active');
                setTimeout(() => pulse.classList.remove('active'), 1500);
            }
        }

        if (animate) {
            setTimeout(() => updateMapDetailCard(dest), 600);
        } else {
            updateMapDetailCard(dest);
        }
    }

    function updateMapDetailCard(dest) {
        document.getElementById('map-detail-img').src = dest.image_url;
        document.getElementById('map-detail-title').textContent = dest.name;
        document.getElementById('map-detail-reviews').textContent = `${dest.avg_rating} (${dest.review_count} verified reviews)`;
        document.getElementById('map-detail-desc').textContent = dest.short_description;
        document.getElementById('map-detail-hours').textContent = dest.opening_hours;
        document.getElementById('map-detail-entrance').textContent = formatFee(dest.entrance_fee);
        document.getElementById('map-detail-distance').textContent = dest.distance_label;

        const tag = document.getElementById('map-detail-tag');
        if (tag) {
            tag.textContent = dest.badge_label;
            tag.style.background = dest.color_hex;
        }
    }

    // =========================================================================
    // 5. Explore More Modal (Full DB Details + Nearby Hotels + Live Reviews)
    // =========================================================================
    async function openExploreModal(destId) {
        const dest = state.destinations.find((d) => parseInt(d.destination_id, 10) === parseInt(destId, 10));
        const overlay = document.getElementById('explore-modal-overlay');
        if (!dest || !overlay) return;

        document.getElementById('modal-ext-img').src = dest.image_url;
        document.getElementById('modal-ext-title').textContent = dest.name;
        document.getElementById('modal-ext-dist').textContent = dest.distance_label;
        document.getElementById('modal-ext-category').textContent = dest.badge_label;
        document.getElementById('modal-ext-category-bg').style.background = dest.color_hex;
        document.getElementById('modal-ext-best-time').textContent = `Best: ${dest.best_time_to_visit}`;
        document.getElementById('modal-ext-stars').innerHTML = starsHtml(dest.avg_rating);
        document.getElementById('modal-ext-rating').textContent = `${dest.avg_rating} (${dest.review_count})`;
        document.getElementById('modal-ext-duration').textContent = `· ${dest.estimated_duration}`;
        document.getElementById('modal-ext-municipality').textContent = `· ${dest.municipality}, Ilocos Sur`;

        document.getElementById('modal-ext-history').textContent = dest.historical_background;
        document.getElementById('modal-ext-culture').textContent = dest.cultural_significance;
        document.getElementById('modal-ext-love').textContent = dest.visitor_highlights;

        document.getElementById('modal-ext-hours').textContent = dest.opening_hours;
        document.getElementById('modal-ext-entrance').textContent = formatFee(dest.entrance_fee);
        document.getElementById('modal-ext-parking').textContent = dest.parking_info;
        document.getElementById('modal-ext-safety').textContent = dest.safety_note;

        // Render Nearby Hotels from destination_hotels join
        const hotelsContainer = document.getElementById('modal-ext-hotels');
        const nearby = dest.nearby_hotels || [];
        hotelsContainer.innerHTML = nearby.length ? nearby.map((h) => `
            <div class="hotel-card-container">
                <div class="hotel-card-info">
                    <div class="hotel-card-name">${escapeHtml(h.name)}</div>
                    <div class="hotel-card-meta">
                        <span class="hotel-card-rating">${escapeHtml(h.rating)}</span>
                        <span class="hotel-card-reviews">${escapeHtml(h.review_count)} reviews · ${formatPeso(h.price_per_night)}/night</span>
                    </div>
                </div>
            </div>
        `).join('') : '<p style="font-size:12px;color:#6B7280;">No partner hotels linked yet.</p>';

        // Prepare review form destination_id
        const revForm = document.getElementById('modal-review-form');
        if (revForm) {
            revForm.dataset.destId = dest.destination_id;
            revForm.reset();
            const fb = document.getElementById('review-feedback');
            if (fb) { fb.textContent = ''; fb.className = 'review-feedback'; }
        }

        overlay.style.display = 'flex';
        void overlay.offsetWidth;
        overlay.style.opacity = '1';

        loadDestinationReviews(dest.destination_id);
    }

    async function loadDestinationReviews(destId) {
        const list = document.getElementById('modal-reviews-list');
        if (!list) return;
        list.innerHTML = '<div style="font-size:13px;color:#6B7280;">Loading verified reviews...</div>';
        try {
            const res = await fetch(`${API_BASE}?action=reviews&destination_id=${encodeURIComponent(destId)}`);
            const data = await res.json();
            const reviews = data.reviews || [];
            if (!reviews.length) {
                list.innerHTML = '<div style="font-size:13px;color:#6B7280;">No approved reviews yet. Be the first to share your experience!</div>';
                return;
            }
            list.innerHTML = reviews.map((r) => `
                <div class="review-card">
                    <div class="review-card-top">
                        <span class="review-author">${escapeHtml(r.reviewer_name)}</span>
                        <span class="review-stars">${starsHtml(r.rating)}</span>
                    </div>
                    <div class="review-comment">${escapeHtml(r.comment)}</div>
                    <div class="review-date">${escapeHtml(String(r.created_at).slice(0, 10))}</div>
                </div>
            `).join('');
        } catch (err) {
            list.innerHTML = '<div style="font-size:13px;color:#DC2626;">Could not load reviews right now.</div>';
        }
    }

    // =========================================================================
    // 6. Live Featured Tour Route Section
    // =========================================================================
    function renderTourRoute() {
        const pkg = state.tourPackages.find((p) => Number(p.is_featured) === 1) || state.tourPackages[0];
        if (!pkg || !pkg.stops || !pkg.stops.length) return;
        state.activePackage = pkg;

        const titleEl = document.getElementById('tour-route-title');
        const subEl = document.getElementById('tour-route-subtitle');
        const timeline = document.getElementById('tour-timeline');
        const bookPkgBtn = document.getElementById('tour-book-pkg-btn');

        if (titleEl) titleEl.textContent = pkg.title;
        if (subEl) subEl.textContent = pkg.subtitle;
        if (bookPkgBtn) bookPkgBtn.href = `planner.html?package_id=${pkg.package_id}`;

        if (timeline) {
            timeline.innerHTML = pkg.stops.map((s, idx) => `
                <div class="tour-stop ${idx === 0 ? 'active' : ''}" data-stop-idx="${idx}">
                    <div class="tour-stop-marker-wrap">
                        <div class="tour-stop-number">${idx + 1}</div>
                        ${idx < pkg.stops.length - 1 ? '<div class="tour-stop-line"></div>' : ''}
                    </div>
                    <div class="tour-stop-info">
                        <div class="tour-stop-time">${escapeHtml(s.scheduled_time)}</div>
                        <div class="tour-stop-title">${escapeHtml(s.activity_title)}</div>
                        <div class="tour-stop-desc">${escapeHtml(s.activity_description)}</div>
                    </div>
                </div>
            `).join('');

            timeline.querySelectorAll('.tour-stop').forEach((el) => {
                el.addEventListener('click', () => {
                    const idx = parseInt(el.dataset.stopIdx, 10);
                    timeline.querySelectorAll('.tour-stop').forEach((s) => s.classList.remove('active'));
                    el.classList.add('active');
                    updateTourStopPreview(pkg.stops[idx], idx + 1);
                });
            });
        }

        updateTourStopPreview(pkg.stops[0], 1);
    }

    function updateTourStopPreview(stop, num) {
        if (!stop) return;
        const imgEl = document.getElementById('tour-detail-img');
        if (imgEl) {
            imgEl.style.opacity = '0';
            setTimeout(() => {
                imgEl.src = stop.destination_image;
                imgEl.style.opacity = '1';
            }, 150);
        }
        document.getElementById('tour-detail-badge').textContent = `Stop ${num} · ${stop.scheduled_time}`;
        document.getElementById('tour-detail-title').textContent = stop.activity_title;
        document.getElementById('tour-detail-desc').textContent = stop.activity_description + (stop.tip ? ` Tip: ${stop.tip}` : '');
    }

    // =========================================================================
    // 7. Event Listeners & Interactions
    // =========================================================================
    document.addEventListener('DOMContentLoaded', () => {
        // Plan a Trip Kalesa Loader
        const planTripBtn = document.getElementById('plan-trip-btn');
        if (planTripBtn) {
            planTripBtn.addEventListener('click', () => {
                const loader = document.getElementById('loading-screen');
                const kalesa = document.getElementById('kalesa-anim');
                loader.style.display = 'block';
                void loader.offsetWidth;
                loader.style.opacity = '1';
                if (kalesa) {
                    kalesa.classList.remove('kalesa-moving');
                    void kalesa.offsetWidth;
                    kalesa.classList.add('kalesa-moving');
                }
                setTimeout(() => { window.location.href = 'planner.html'; }, 2000);
            });
        }

        // Smooth scroll targets
        document.querySelectorAll('[data-target]').forEach((elem) => {
            elem.addEventListener('click', () => {
                const target = document.querySelector(elem.getAttribute('data-target'));
                if (target) target.scrollIntoView({ behavior: 'smooth' });
            });
        });

        // Sticky Navbar
        window.addEventListener('scroll', () => {
            const navbar = document.getElementById('navbar');
            if (navbar) navbar.classList.toggle('scrolled', window.scrollY > 50);
        });

        // Destination Search Input
        const searchInput = document.getElementById('dest-search-input');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                state.searchQuery = e.target.value;
                renderDestinationGrid();
            });
        }

        // Vehicle Toggle
        const triBtn = document.getElementById('tricycle-btn');
        const kalBtn = document.getElementById('kalesa-btn');
        const vehImg = document.getElementById('vehicle-img');
        if (triBtn && kalBtn && vehImg) {
            triBtn.onclick = () => {
                vehImg.src = '../images/tricycle-mode.png';
                triBtn.classList.add('active'); triBtn.classList.remove('inactive');
                kalBtn.classList.add('inactive'); kalBtn.classList.remove('active');
            };
            kalBtn.onclick = () => {
                vehImg.src = '../images/kalesa-mode.png';
                kalBtn.classList.add('active'); kalBtn.classList.remove('inactive');
                triBtn.classList.add('inactive'); triBtn.classList.remove('active');
            };
        }

        // Explore More Modal Open/Close
        const mapExploreBtn = document.getElementById('map-explore-btn');
        const exploreOverlay = document.getElementById('explore-modal-overlay');
        const closeExploreBtn = document.getElementById('close-explore-modal');

        if (mapExploreBtn) {
            mapExploreBtn.addEventListener('click', () => {
                if (state.selectedDestId) openExploreModal(state.selectedDestId);
            });
        }
        const closeExploreModal = () => {
            if (!exploreOverlay) return;
            exploreOverlay.style.opacity = '0';
            setTimeout(() => { exploreOverlay.style.display = 'none'; }, 280);
        };
        if (closeExploreBtn) closeExploreBtn.addEventListener('click', closeExploreModal);
        if (exploreOverlay) {
            exploreOverlay.addEventListener('click', (e) => {
                if (e.target === exploreOverlay) closeExploreModal();
            });
        }

        // Submit Review Form
        const reviewForm = document.getElementById('modal-review-form');
        if (reviewForm) {
            reviewForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fb = document.getElementById('review-feedback');
                const destId = parseInt(reviewForm.dataset.destId || '0', 10);
                const fd = new FormData(reviewForm);
                const payload = {
                    destination_id: destId,
                    reviewer_name: fd.get('reviewer_name'),
                    reviewer_email: fd.get('reviewer_email'),
                    rating: parseInt(fd.get('rating'), 10),
                    comment: fd.get('comment'),
                };
                fb.textContent = 'Submitting review...';
                fb.className = 'review-feedback';
                try {
                    const res = await fetch(`${API_BASE}?action=submit_review`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload),
                    });
                    const data = await res.json();
                    if (!res.ok || data.status !== 'success') throw new Error(data.message || 'Submission failed.');
                    fb.textContent = data.message;
                    fb.className = 'review-feedback ok';
                    reviewForm.reset();
                } catch (err) {
                    fb.textContent = err.message;
                    fb.className = 'review-feedback err';
                }
            });
        }

        // Start Guided Tour Button
        const tourStartBtn = document.getElementById('tour-start-btn');
        if (tourStartBtn) {
            tourStartBtn.addEventListener('click', () => {
                document.querySelector('.map-section')?.scrollIntoView({ behavior: 'smooth' });
                const firstStop = state.activePackage?.stops?.[0];
                if (firstStop) {
                    setTimeout(() => selectMapDestination(firstStop.destination_id, true), 700);
                }
            });
        }

        // Booking Lookup Modal
        const lookupBtn = document.getElementById('open-lookup-btn');
        const lookupOverlay = document.getElementById('lookup-modal-overlay');
        const lookupClose = document.getElementById('close-lookup-modal');
        const lookupForm = document.getElementById('lookup-booking-form');
        const lookupOutput = document.getElementById('lookup-result-output');

        if (lookupBtn && lookupOverlay) {
            lookupBtn.addEventListener('click', () => lookupOverlay.classList.add('open'));
        }
        if (lookupClose && lookupOverlay) {
            lookupClose.addEventListener('click', () => lookupOverlay.classList.remove('open'));
            lookupOverlay.addEventListener('click', (e) => {
                if (e.target === lookupOverlay) lookupOverlay.classList.remove('open');
            });
        }
        if (lookupForm && lookupOutput) {
            lookupForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const ref = document.getElementById('lookup-ref').value.trim();
                const email = document.getElementById('lookup-email').value.trim();
                lookupOutput.innerHTML = '<p style="font-size:13px;color:#6B7280;margin-top:12px;">Searching reservation records...</p>';
                try {
                    const res = await fetch(`${API_BASE}?action=lookup_booking&reference=${encodeURIComponent(ref)}&email=${encodeURIComponent(email)}`);
                    const data = await res.json();
                    if (!res.ok || data.status !== 'success') throw new Error(data.message || 'Booking not found.');
                    const b = data.booking;
                    const destNames = (b.destinations || []).map((d) => `${d.name} (Day ${d.planned_day})`).join(', ') || 'Custom Ilocos Sur Tour';
                    lookupOutput.innerHTML = `
                        <div class="lookup-result-card">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                                <strong style="font-size:16px;color:#1A2332;">${escapeHtml(b.booking_reference)}</strong>
                                <span class="status-pill status-${escapeHtml(b.booking_status)}">${escapeHtml(b.booking_status)}</span>
                            </div>
                            <div><strong>Traveler:</strong> ${escapeHtml(b.full_name)} (${escapeHtml(b.traveler_type)}, ${b.travelers_count} pax)</div>
                            <div><strong>Schedule:</strong> ${escapeHtml(b.departure_date)} ${b.return_date ? '→ ' + escapeHtml(b.return_date) : '(One-way)'} · ${b.trip_duration_days} days</div>
                            <div><strong>Accommodation:</strong> ${escapeHtml(b.hotel_name || 'None selected')}${b.room_type ? ' (' + escapeHtml(b.room_type) + ')' : ''}</div>
                            <div><strong>Destinations:</strong> ${escapeHtml(destNames)}</div>
                            <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #E2E8F0;padding-top:8px;margin-top:4px;">
                                <span><strong>Total:</strong> ${formatPeso(b.total_amount)} (${escapeHtml(b.payment_method || 'N/A')})</span>
                                <span class="status-pill status-${escapeHtml(b.payment_status || 'Pending')}">Payment: ${escapeHtml(b.payment_status || 'Pending')}</span>
                            </div>
                        </div>
                    `;
                } catch (err) {
                    lookupOutput.innerHTML = `<div class="api-banner-error" style="margin-top:12px;">${escapeHtml(err.message)}</div>`;
                }
            });
        }

        // Load live data
        loadPortalData();
    });
})();
