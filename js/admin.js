/**
 * Ilocos Sur Tourism Portal — Admin Management SPA Controller
 * Session + CSRF + RBAC integrated with backend/admin_auth.php & backend/admin_api.php
 */
(function () {
    'use strict';

    const AUTH_API = '../backend/api/admin_auth.php';
    const ADMIN_API = '../backend/api/admin_api.php';

    const state = {
        admin: null,
        csrfToken: '',
        activePanel: 'dashboard',
        categories: [],
        destinations: [],
        hotels: [],
        packages: [],
        roles: [],
    };

    const PANEL_TITLES = {
        dashboard: 'Dashboard Overview',
        bookings: 'Booking Management',
        payments: 'Payment Transactions',
        destinations: 'Destinations Management',
        hotels: 'Partner Hotels',
        packages: 'Tour Packages & Itineraries',
        customers: 'Customer Accounts',
        reviews: 'Visitor Reviews Moderation',
        announcements: 'Announcements & Advisories (CMS)',
        admins: 'Administrator Accounts & Roles',
        reports: 'Reports & Analytics',
    };

    const esc = (v) => {
        const d = document.createElement('div');
        d.textContent = v == null ? '' : String(v);
        return d.innerHTML;
    };

    const peso = (v) => `₱${parseFloat(v || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const STAR_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="#D97706" stroke="none" style="vertical-align:-2px;"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

    function toast(msg, isError = false) {
        const el = document.getElementById('admin-toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.toggle('err', isError);
        el.classList.add('show');
        setTimeout(() => el.classList.remove('show'), 3000);
    }

    async function apiFetch(url, options = {}) {
        const opts = Object.assign({ credentials: 'same-origin' }, options);
        opts.headers = Object.assign({}, opts.headers || {});
        if (opts.method && opts.method !== 'GET') {
            opts.headers['Content-Type'] = 'application/json';
            if (state.csrfToken) {
                opts.headers['X-CSRF-Token'] = state.csrfToken;
            }
        }
        const res = await fetch(url, opts);
        const text = await res.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            throw new Error('Unexpected non-JSON server response. Verify PHP and MySQL are running.');
        }
        if (res.status === 401 && url.indexOf('admin_auth.php') === -1) {
            showLogin();
            throw new Error('Session expired. Please sign in again.');
        }
        if (!res.ok || data.status !== 'success') {
            throw new Error(data.message || 'Request failed.');
        }
        return data;
    }

    // =========================================================================
    // Modal Helpers
    // =========================================================================
    function openModal(title, bodyHtml, footHtml) {
        document.getElementById('modal-title').textContent = title;
        document.getElementById('modal-body').innerHTML = bodyHtml;
        document.getElementById('modal-foot').innerHTML = footHtml;
        document.getElementById('admin-modal').classList.add('open');
    }

    function closeModal() {
        document.getElementById('admin-modal').classList.remove('open');
    }

    // =========================================================================
    // Authentication Flow
    // =========================================================================
    function showLogin() {
        state.admin = null;
        state.csrfToken = '';
        document.getElementById('login-shell').style.display = 'flex';
        document.getElementById('admin-shell').classList.remove('active');
    }

    function showDashboardShell(admin, csrfToken) {
        state.admin = admin;
        state.csrfToken = csrfToken;

        document.getElementById('login-shell').style.display = 'none';
        document.getElementById('admin-shell').classList.add('active');
        document.getElementById('admin-name-display').textContent = admin.full_name;
        document.getElementById('admin-role-display').textContent = admin.role_name;
        const avatarEl = document.getElementById('admin-avatar-initials');
        if (avatarEl) {
            const parts = String(admin.full_name || 'AD').trim().split(/\s+/);
            avatarEl.textContent = (parts[0][0] + (parts[1]?.[0] || parts[0][1] || '')).toUpperCase();
        }

        // Enforce RBAC visibility on sidebar items
        document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
            const perm = btn.dataset.perm;
            if (!perm) {
                btn.classList.remove('hidden');
            } else {
                btn.classList.toggle('hidden', !Number(admin[perm]));
            }
        });

        switchPanel('dashboard');
    }

    async function checkSession() {
        try {
            const data = await apiFetch(`${AUTH_API}?action=me`);
            showDashboardShell(data.admin, data.csrf_token);
        } catch {
            showLogin();
        }
    }

    // =========================================================================
    // Panel Switching
    // =========================================================================
    function switchPanel(panel) {
        state.activePanel = panel;
        document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.panel === panel);
        });
        document.querySelectorAll('.panel').forEach((sec) => {
            sec.classList.toggle('active', sec.id === `panel-${panel}`);
        });
        document.getElementById('topbar-title').textContent = PANEL_TITLES[panel] || 'Admin';
        document.getElementById('admin-sidebar').classList.remove('open');
        loadPanelData(panel);
    }

    async function loadPanelData(panel) {
        try {
            switch (panel) {
                case 'dashboard':     await loadDashboard(); break;
                case 'bookings':      await loadBookings(); break;
                case 'payments':      await loadPayments(); break;
                case 'destinations':  await loadDestinations(); break;
                case 'hotels':        await loadHotels(); break;
                case 'packages':      await loadPackages(); break;
                case 'customers':     await loadCustomers(); break;
                case 'reviews':       await loadReviews(); break;
                case 'announcements': await loadAnnouncements(); break;
                case 'admins':        await loadAdmins(); break;
                case 'reports':       await loadReports(); break;
            }
        } catch (err) {
            toast(err.message, true);
        }
    }

    // =========================================================================
    // 1. Dashboard Panel
    // =========================================================================
    async function loadDashboard() {
        const data = await apiFetch(`${ADMIN_API}?action=dashboard`);
        const k = data.kpis || {};

        const pbBadge = document.getElementById('badge-pending-bookings');
        if (pbBadge) {
            pbBadge.textContent = k.pending_bookings || 0;
            pbBadge.style.display = Number(k.pending_bookings) > 0 ? 'inline-block' : 'none';
        }
        const prBadge = document.getElementById('badge-pending-reviews');
        if (prBadge) {
            prBadge.textContent = k.pending_reviews || 0;
            prBadge.style.display = Number(k.pending_reviews) > 0 ? 'inline-block' : 'none';
        }

        document.getElementById('dashboard-kpis').innerHTML = `
            <div class="kpi-card primary-kpi">
                <div class="kpi-label">Verified Revenue</div>
                <div class="kpi-value">${peso(k.paid_revenue)}</div>
                <div class="kpi-sub">Pending ${peso(k.pending_revenue)}</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Total Bookings</div>
                <div class="kpi-value">${k.total_bookings || 0}</div>
                <div class="kpi-sub">${k.confirmed_bookings || 0} confirmed · ${k.pending_bookings || 0} pending</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Travelers</div>
                <div class="kpi-value">${k.total_customers || 0}</div>
                <div class="kpi-sub">Registered customer accounts</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Active Destinations</div>
                <div class="kpi-value">${k.active_destinations || 0}</div>
                <div class="kpi-sub">${k.active_announcements || 0} live announcements</div>
            </div>
            <div class="kpi-card">
                <div class="kpi-label">Pending Reviews</div>
                <div class="kpi-value">${k.pending_reviews || 0}</div>
                <div class="kpi-sub">Awaiting approval</div>
            </div>
        `;

        // Segmented proportional bar + editorial breakdown table
        const statuses = data.booking_statuses || [];
        const totalStatusCount = Math.max(1, statuses.reduce((acc, s) => acc + Number(s.count), 0));
        const swatchColors = { Confirmed: '#2E6B4E', Pending: '#B4741B', Completed: '#325A7E', Cancelled: '#A63D33' };
        document.getElementById('chart-booking-statuses').innerHTML = statuses.length
            ? `
                <div class="seg-bar">
                    ${statuses.map((s) => `<div class="seg-slice seg-${esc(s.booking_status)}" style="width:${(Number(s.count) / totalStatusCount) * 100}%" title="${esc(s.booking_status)}: ${s.count}"></div>`).join('')}
                </div>
                <div class="status-breakdown-list">
                    ${statuses.map((s) => {
                        const pct = Math.round((Number(s.count) / totalStatusCount) * 100);
                        return `
                            <div class="status-breakdown-row">
                                <span class="status-label-wrap">
                                    <span class="status-swatch" style="background:${swatchColors[s.booking_status] || '#78716C'}"></span>
                                    ${esc(s.booking_status)}
                                </span>
                                <span class="status-count">${s.count} booking${Number(s.count) === 1 ? '' : 's'} (${pct}%)</span>
                                <span class="status-amount">${peso(s.amount)}</span>
                            </div>
                        `;
                    }).join('')}
                </div>
            `
            : '<p style="font-size:13px;color:#78716C;">No booking records yet.</p>';

        // Ranked single-hue destination demand list
        const topD = data.top_destinations || [];
        const maxDest = Math.max(1, ...topD.map((d) => Number(d.total_bookings)));
        document.getElementById('chart-top-destinations').innerHTML = `<div class="ranked-list">${topD.map((d, idx) => `
            <div class="ranked-row">
                <span class="rank-num">${String(idx + 1).padStart(2, '0')}</span>
                <div class="ranked-main">
                    <div class="ranked-top">
                        <span class="ranked-name">${esc(d.name)}</span>
                        <span class="ranked-meta">${esc(d.category_name)} · ${esc(d.avg_rating)} / 5</span>
                    </div>
                    <div class="hairline-track"><div class="hairline-fill" style="width:${Math.max(8, (Number(d.total_bookings) / maxDest) * 100)}%"></div></div>
                </div>
                <span class="ranked-metric">${d.total_bookings}</span>
            </div>
        `).join('')}</div>`;

        // Recent bookings
        document.getElementById('dash-recent-bookings').innerHTML = (data.recent_bookings || []).map((b) => `
            <tr>
                <td><strong>${esc(b.booking_reference)}</strong></td>
                <td>${esc(b.customer_name)}</td>
                <td>${esc(b.departure_date)}</td>
                <td>${peso(b.total_amount)}</td>
                <td><span class="badge b-${esc(b.booking_status)}">${esc(b.booking_status)}</span></td>
            </tr>
        `).join('') || '<tr><td colspan="5">No bookings yet.</td></tr>';

        // Clean minimal timeline audit log
        document.getElementById('dash-recent-logs').innerHTML = (data.recent_logs || []).slice(0, 6).map((l) => `
            <div class="activity-item">
                <span class="activity-dot"></span>
                <div class="activity-body">
                    <strong>${esc(l.admin_name)}</strong>
                    <span class="activity-action-code">${esc(l.action.replace(/_/g, ' '))}</span>
                    <div class="activity-detail">${esc(l.details)}</div>
                </div>
                <span class="activity-time">${esc(String(l.created_at).slice(5, 16))}</span>
            </div>
        `).join('') || '<p style="font-size:13px;color:#78716C;">No admin actions logged yet.</p>';
    }

    // =========================================================================
    // 2. Bookings Management
    // =========================================================================
    async function loadBookings() {
        const status = document.getElementById('booking-status-filter')?.value || 'All';
        const search = document.getElementById('booking-search')?.value || '';
        const data = await apiFetch(`${ADMIN_API}?action=list_bookings&status=${encodeURIComponent(status)}&search=${encodeURIComponent(search)}`);
        const rows = data.bookings || [];

        document.getElementById('bookings-tbody').innerHTML = rows.map((b) => `
            <tr>
                <td><strong>${esc(b.booking_reference)}</strong></td>
                <td>${esc(b.customer_name)}<br><small style="color:#6B7280;">${esc(b.customer_email)}</small></td>
                <td>${esc(b.traveler_type)} · ${b.group_size} pax · ${b.trip_duration_days}d<br><small style="color:#6B7280;">${esc(b.budget_tier)} · ${b.destinations_count} spots</small></td>
                <td>${esc(b.departure_date)}</td>
                <td>${esc(b.hotel_name)}</td>
                <td><strong>${peso(b.total_amount)}</strong></td>
                <td><span class="badge b-${esc(b.booking_status)}">${esc(b.booking_status)}</span></td>
                <td><span class="badge b-${esc(b.payment_status)}">${esc(b.payment_status)}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-view-booking="${b.booking_id}" type="button">Manage</button>
                    <button class="btn btn-danger btn-sm" data-del-booking="${b.booking_id}" type="button">Delete</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="9">No bookings found.</td></tr>';

        document.querySelectorAll('[data-view-booking]').forEach((btn) => {
            btn.addEventListener('click', () => openBookingModal(Number(btn.dataset.viewBooking)));
        });
        document.querySelectorAll('[data-del-booking]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Permanently delete this booking and its linked payments/accommodation?')) return;
                try {
                    await apiFetch(`${ADMIN_API}?action=delete_booking`, {
                        method: 'POST',
                        body: JSON.stringify({ booking_id: Number(btn.dataset.delBooking) }),
                    });
                    toast('Booking deleted.');
                    loadBookings();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    async function openBookingModal(bookingId) {
        try {
            const data = await apiFetch(`${ADMIN_API}?action=get_booking&id=${bookingId}`);
            const b = data.booking;
            const destList = (b.destinations || []).map((d) => `Day ${d.planned_day}: ${d.name} (${d.municipality})`).join('<br>') || 'None selected';
            const acc = b.accommodation
                ? `${esc(b.accommodation.hotel_name || b.accommodation.custom_hotel_name)} (${esc(b.accommodation.room_type)}) · ${esc(b.accommodation.check_in_date)} to ${esc(b.accommodation.check_out_date)} · ${peso(b.accommodation.accommodation_cost)}`
                : 'No accommodation booked';
            const pays = (b.payments || []).map((p) => `${esc(p.transaction_ref)} · ${esc(p.payment_method)} ${p.account_last4 ? '(•••• ' + esc(p.account_last4) + ')' : ''} · ${peso(p.amount)} · <strong>${esc(p.payment_status)}</strong>`).join('<br>') || 'No payment record';

            const body = `
                <div class="form-grid-2" style="font-size:13px;margin-bottom:18px;">
                    <div><strong>Reference:</strong> ${esc(b.booking_reference)}</div>
                    <div><strong>Total Amount:</strong> ${peso(b.total_amount)}</div>
                    <div><strong>Customer:</strong> ${esc(b.full_name)} (${esc(b.nationality)})</div>
                    <div><strong>Contact:</strong> ${esc(b.email)} · ${esc(b.phone)}</div>
                    <div><strong>Passport / ID:</strong> ${esc(b.passport_number)} (exp ${esc(b.passport_expiry)})</div>
                    <div><strong>Trip:</strong> ${esc(b.trip_type)} · ${esc(b.origin_city)} → ${esc(b.destination_city)}</div>
                    <div><strong>Dates:</strong> ${esc(b.departure_date)} ${b.return_date ? 'to ' + esc(b.return_date) : ''}</div>
                    <div><strong>Class / Seat:</strong> ${esc(b.flight_class)} · ${esc(b.seat_preference)}</div>
                    <div class="form-span-2"><strong>Selected Destinations:</strong><br>${destList}</div>
                    <div class="form-span-2"><strong>Accommodation:</strong><br>${acc}</div>
                    <div class="form-span-2"><strong>Payments:</strong><br>${pays}</div>
                </div>
                <form id="modal-booking-form">
                    <div class="form-group">
                        <label>Booking Status</label>
                        <select name="booking_status" class="form-control">
                            ${['Pending', 'Confirmed', 'Completed', 'Cancelled'].map((s) => `<option value="${s}" ${b.booking_status === s ? 'selected' : ''}>${s}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Admin Notes</label>
                        <textarea name="admin_notes" class="form-control" placeholder="Verification remarks or special handling notes...">${esc(b.admin_notes || '')}</textarea>
                    </div>
                </form>
            `;
            openModal(`Manage Booking ${b.booking_reference}`, body, `
                <button class="btn btn-outline" type="button" id="m-cancel">Close</button>
                <button class="btn btn-primary" type="button" id="m-save">Save Changes</button>
            `);
            document.getElementById('m-cancel').onclick = closeModal;
            document.getElementById('m-save').onclick = async () => {
                const form = document.getElementById('modal-booking-form');
                try {
                    await apiFetch(`${ADMIN_API}?action=update_booking`, {
                        method: 'POST',
                        body: JSON.stringify({
                            booking_id: b.booking_id,
                            booking_status: form.elements['booking_status'].value,
                            admin_notes: form.elements['admin_notes'].value,
                        }),
                    });
                    toast('Booking updated.');
                    closeModal();
                    loadBookings();
                } catch (e) { toast(e.message, true); }
            };
        } catch (err) { toast(err.message, true); }
    }

    // =========================================================================
    // 3. Payments Management
    // =========================================================================
    async function loadPayments() {
        const status = document.getElementById('payment-status-filter')?.value || 'All';
        const data = await apiFetch(`${ADMIN_API}?action=list_payments&status=${encodeURIComponent(status)}`);
        const rows = data.payments || [];

        document.getElementById('payments-tbody').innerHTML = rows.map((p) => `
            <tr>
                <td><strong>${esc(p.transaction_ref)}</strong></td>
                <td>${esc(p.booking_reference)}</td>
                <td>${esc(p.customer_name)}<br><small style="color:#6B7280;">${esc(p.customer_email)}</small></td>
                <td>${esc(p.payment_method)}</td>
                <td>${p.account_last4 ? '•••• ' + esc(p.account_last4) : '—'}</td>
                <td><strong>${peso(p.amount)}</strong></td>
                <td><span class="badge b-${esc(p.payment_status)}">${esc(p.payment_status)}</span></td>
                <td>${esc(p.verified_by_name || '—')}</td>
                <td class="actions-cell">
                    ${p.payment_status !== 'Paid' ? `<button class="btn btn-success btn-sm" data-pay-act="Paid" data-pay-id="${p.payment_id}" type="button">Mark Paid</button>` : ''}
                    ${p.payment_status === 'Paid' ? `<button class="btn btn-danger btn-sm" data-pay-act="Refunded" data-pay-id="${p.payment_id}" type="button">Refund</button>` : ''}
                    ${p.payment_status === 'Pending' ? `<button class="btn btn-outline btn-sm" data-pay-act="Failed" data-pay-id="${p.payment_id}" type="button">Mark Failed</button>` : ''}
                </td>
            </tr>
        `).join('') || '<tr><td colspan="9">No payment records found.</td></tr>';

        document.querySelectorAll('[data-pay-act]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const newStatus = btn.dataset.payAct;
                const payId = Number(btn.dataset.payId);
                try {
                    await apiFetch(`${ADMIN_API}?action=update_payment`, {
                        method: 'POST',
                        body: JSON.stringify({
                            payment_id: payId,
                            payment_status: newStatus,
                            auto_confirm_booking: newStatus === 'Paid',
                        }),
                    });
                    toast(`Payment marked as ${newStatus}.`);
                    loadPayments();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    // =========================================================================
    // 4. Destinations Management
    // =========================================================================
    async function loadDestinations() {
        const data = await apiFetch(`${ADMIN_API}?action=list_destinations`);
        state.destinations = data.destinations || [];
        state.categories = data.categories || [];

        document.getElementById('destinations-tbody').innerHTML = state.destinations.map((d) => `
            <tr>
                <td><strong>${esc(d.name)}</strong></td>
                <td><span class="cat-tag"><span class="cat-dot" style="background:${esc(d.color_hex)};"></span>${esc(d.category_name)}</span></td>
                <td>${esc(d.municipality)}</td>
                <td>${parseFloat(d.entrance_fee) > 0 ? peso(d.entrance_fee) : 'Free'}</td>
                <td><span class="rating-pill">${STAR_SVG} ${esc(d.avg_rating)} <small style="color:#6B7280;font-weight:400;">(${d.approved_reviews})</small></span></td>
                <td>${d.total_bookings}</td>
                <td><span class="badge b-${esc(d.status)}">${esc(d.status)}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-edit-dest="${d.destination_id}" type="button">Edit</button>
                    <button class="btn btn-danger btn-sm" data-del-dest="${d.destination_id}" type="button">Delete</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="8">No destinations found.</td></tr>';

        document.querySelectorAll('[data-edit-dest]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const dest = state.destinations.find((d) => Number(d.destination_id) === Number(btn.dataset.editDest));
                openDestinationModal(dest);
            });
        });
        document.querySelectorAll('[data-del-dest]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Delete or deactivate this destination?')) return;
                try {
                    const res = await apiFetch(`${ADMIN_API}?action=delete_destination`, {
                        method: 'POST',
                        body: JSON.stringify({ destination_id: Number(btn.dataset.delDest) }),
                    });
                    toast(res.message);
                    loadDestinations();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    function openDestinationModal(d = null) {
        const isEdit = Boolean(d);
        const catOptions = state.categories.map((c) =>
            `<option value="${c.category_id}" ${d && Number(d.category_id) === Number(c.category_id) ? 'selected' : ''}>${esc(c.name)}</option>`
        ).join('');

        const body = `
            <form id="modal-dest-form" class="form-grid-2">
                <div class="form-group"><label>Destination Name *</label><input name="name" class="form-control" value="${esc(d?.name || '')}" required></div>
                <div class="form-group"><label>Category *</label><select name="category_id" class="form-control" required>${catOptions}</select></div>
                <div class="form-group"><label>Municipality</label><input name="municipality" class="form-control" value="${esc(d?.municipality || 'Vigan City')}"></div>
                <div class="form-group"><label>Entrance Fee (PHP, 0 = Free)</label><input type="number" step="0.01" min="0" name="entrance_fee" class="form-control" value="${esc(d?.entrance_fee ?? 0)}"></div>
                <div class="form-group"><label>Distance from Vigan (km)</label><input type="number" step="0.1" min="0" name="distance_km" class="form-control" value="${esc(d?.distance_km ?? 0)}"></div>
                <div class="form-group"><label>Distance Description</label><input name="distance_label" class="form-control" value="${esc(d?.distance_label || '0 km from Vigan')}"></div>
                <div class="form-group"><label>Opening Hours</label><input name="opening_hours" class="form-control" value="${esc(d?.opening_hours || '6:00 AM – 6:00 PM')}"></div>
                <div class="form-group"><label>Best Time to Visit</label><input name="best_time_to_visit" class="form-control" value="${esc(d?.best_time_to_visit || 'Early morning (6–9 AM)')}"></div>
                <div class="form-group"><label>Map X % (0–100)</label><input type="number" step="0.5" min="0" max="100" name="map_x_percent" class="form-control" value="${esc(d?.map_x_percent ?? 43)}"></div>
                <div class="form-group"><label>Map Y % (0–100)</label><input type="number" step="0.5" min="0" max="100" name="map_y_percent" class="form-control" value="${esc(d?.map_y_percent ?? 30)}"></div>
                <div class="form-group"><label>Image URL / Relative Asset Path</label><input name="image_url" class="form-control" value="${esc(d?.image_url || '../images/vigan-heritage-village.png')}"></div>
                <div class="form-group"><label>Status</label>
                    <select name="status" class="form-control">
                        <option value="Active" ${(!d || d.status === 'Active') ? 'selected' : ''}>Active (Public)</option>
                        <option value="Inactive" ${(d && d.status === 'Inactive') ? 'selected' : ''}>Inactive (Hidden)</option>
                    </select>
                </div>
                <div class="form-group form-span-2"><label>Short Description *</label><input name="short_description" class="form-control" value="${esc(d?.short_description || '')}" required></div>
                <div class="form-group form-span-2"><label>Historical Background</label><textarea name="historical_background" class="form-control">${esc(d?.historical_background || '')}</textarea></div>
                <div class="form-group form-span-2"><label>Cultural Significance</label><textarea name="cultural_significance" class="form-control">${esc(d?.cultural_significance || '')}</textarea></div>
                <div class="form-group form-span-2"><label>Why Visitors Love This Place</label><textarea name="visitor_highlights" class="form-control">${esc(d?.visitor_highlights || '')}</textarea></div>
                <div class="form-group"><label>Parking Info</label><input name="parking_info" class="form-control" value="${esc(d?.parking_info || 'Available nearby')}"></div>
                <div class="form-group"><label>Safety Note</label><input name="safety_note" class="form-control" value="${esc(d?.safety_note || 'Stay hydrated and follow local guidelines.')}"></div>
            </form>
        `;
        openModal(isEdit ? `Edit Destination: ${d.name}` : 'Add New Destination', body, `
            <button class="btn btn-outline" type="button" id="m-cancel">Cancel</button>
            <button class="btn btn-primary" type="button" id="m-save">Save Destination</button>
        `);
        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('m-save').onclick = async () => {
            const fd = Object.fromEntries(new FormData(document.getElementById('modal-dest-form')).entries());
            fd.destination_id = d ? d.destination_id : 0;
            fd.is_featured = 1;
            try {
                await apiFetch(`${ADMIN_API}?action=save_destination`, { method: 'POST', body: JSON.stringify(fd) });
                toast('Destination saved and published.');
                closeModal();
                loadDestinations();
            } catch (e) { toast(e.message, true); }
        };
    }

    // =========================================================================
    // 5. Partner Hotels Management
    // =========================================================================
    async function loadHotels() {
        if (!state.destinations.length) {
            const dRes = await apiFetch(`${ADMIN_API}?action=list_destinations`);
            state.destinations = dRes.destinations || [];
            state.categories = dRes.categories || [];
        }
        const data = await apiFetch(`${ADMIN_API}?action=list_hotels`);
        state.hotels = data.hotels || [];

        document.getElementById('hotels-tbody').innerHTML = state.hotels.map((h) => `
            <tr>
                <td><strong>${esc(h.name)}</strong><br><small style="color:#6B7280;">${esc(h.address)}</small></td>
                <td>${esc(h.municipality)}</td>
                <td>${esc(h.tier)}</td>
                <td><strong>${peso(h.price_per_night)}</strong></td>
                <td>${esc(h.rating)} / 10 (${h.review_count})</td>
                <td><span class="badge b-${esc(h.status)}">${esc(h.status)}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-edit-hotel="${h.hotel_id}" type="button">Edit</button>
                    <button class="btn btn-danger btn-sm" data-del-hotel="${h.hotel_id}" type="button">Delete</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="7">No hotels found.</td></tr>';

        document.querySelectorAll('[data-edit-hotel]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const h = state.hotels.find((item) => Number(item.hotel_id) === Number(btn.dataset.editHotel));
                openHotelModal(h);
            });
        });
        document.querySelectorAll('[data-del-hotel]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Delete this partner hotel?')) return;
                try {
                    await apiFetch(`${ADMIN_API}?action=delete_hotel`, { method: 'POST', body: JSON.stringify({ hotel_id: Number(btn.dataset.delHotel) }) });
                    toast('Hotel deleted.');
                    loadHotels();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    function openHotelModal(h = null) {
        const linked = (h?.linked_dest_ids ? String(h.linked_dest_ids).split(',').map(Number) : []);
        const destChecks = state.destinations.map((d) => `
            <label><input type="checkbox" name="dest_link" value="${d.destination_id}" ${linked.includes(Number(d.destination_id)) ? 'checked' : ''}> ${esc(d.name)}</label>
        `).join('');

        const body = `
            <form id="modal-hotel-form" class="form-grid-2">
                <div class="form-group"><label>Hotel Name *</label><input name="name" class="form-control" value="${esc(h?.name || '')}" required></div>
                <div class="form-group"><label>Municipality</label><input name="municipality" class="form-control" value="${esc(h?.municipality || 'Vigan City')}"></div>
                <div class="form-group form-span-2"><label>Address *</label><input name="address" class="form-control" value="${esc(h?.address || '')}" required></div>
                <div class="form-group"><label>Price per Night (PHP)</label><input type="number" step="0.01" min="0" name="price_per_night" class="form-control" value="${esc(h?.price_per_night ?? 2500)}"></div>
                <div class="form-group"><label>Tier</label>
                    <select name="tier" class="form-control">
                        ${['Budget', 'Mid-Range', 'Premium', 'Luxury'].map((t) => `<option ${h?.tier === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group"><label>Rating (0–10)</label><input type="number" step="0.1" min="0" max="10" name="rating" class="form-control" value="${esc(h?.rating ?? 8.5)}"></div>
                <div class="form-group"><label>Status</label>
                    <select name="status" class="form-control">
                        <option value="Active" ${(!h || h.status === 'Active') ? 'selected' : ''}>Active</option>
                        <option value="Inactive" ${(h && h.status === 'Inactive') ? 'selected' : ''}>Inactive</option>
                    </select>
                </div>
                <div class="form-group"><label>Contact Phone</label><input name="contact_phone" class="form-control" value="${esc(h?.contact_phone || '')}"></div>
                <div class="form-group"><label>Review Count</label><input type="number" min="0" name="review_count" class="form-control" value="${esc(h?.review_count ?? 10)}"></div>
                <div class="form-group form-span-2">
                    <label>Nearby Destinations (M:N link for Public Modal)</label>
                    <div class="checkbox-grid">${destChecks}</div>
                </div>
            </form>
        `;
        openModal(h ? `Edit Hotel: ${h.name}` : 'Add Partner Hotel', body, `
            <button class="btn btn-outline" type="button" id="m-cancel">Cancel</button>
            <button class="btn btn-primary" type="button" id="m-save">Save Hotel</button>
        `);
        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('m-save').onclick = async () => {
            const form = document.getElementById('modal-hotel-form');
            const fd = Object.fromEntries(new FormData(form).entries());
            fd.hotel_id = h ? h.hotel_id : 0;
            fd.destination_ids = Array.from(form.querySelectorAll('input[name="dest_link"]:checked')).map((el) => Number(el.value));
            try {
                await apiFetch(`${ADMIN_API}?action=save_hotel`, { method: 'POST', body: JSON.stringify(fd) });
                toast('Hotel saved.');
                closeModal();
                loadHotels();
            } catch (e) { toast(e.message, true); }
        };
    }

    // =========================================================================
    // 6. Tour Packages & Itinerary Stops
    // =========================================================================
    async function loadPackages() {
        if (!state.destinations.length) {
            const dRes = await apiFetch(`${ADMIN_API}?action=list_destinations`);
            state.destinations = dRes.destinations || [];
            state.categories = dRes.categories || [];
        }
        const data = await apiFetch(`${ADMIN_API}?action=list_packages`);
        state.packages = data.packages || [];

        document.getElementById('packages-tbody').innerHTML = state.packages.map((p) => `
            <tr>
                <td><strong>${esc(p.title)}</strong><br><small style="color:#6B7280;">${esc(p.subtitle)}</small></td>
                <td>${p.duration_days} day${Number(p.duration_days) > 1 ? 's' : ''}</td>
                <td>${esc(p.budget_tier)}</td>
                <td>${esc(p.transport_mode)}</td>
                <td><strong>${peso(p.base_price)}</strong></td>
                <td>${(p.stops || []).length} stops</td>
                <td>${Number(p.is_featured) === 1 ? '<span class="badge b-Approved">Featured</span>' : '—'}</td>
                <td><span class="badge b-${esc(p.status)}">${esc(p.status)}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-edit-pkg="${p.package_id}" type="button">Edit</button>
                    <button class="btn btn-danger btn-sm" data-del-pkg="${p.package_id}" type="button">Delete</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="9">No tour packages found.</td></tr>';

        document.querySelectorAll('[data-edit-pkg]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const p = state.packages.find((item) => Number(item.package_id) === Number(btn.dataset.editPkg));
                openPackageModal(p);
            });
        });
        document.querySelectorAll('[data-del-pkg]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Delete this tour package and its itinerary stops?')) return;
                try {
                    await apiFetch(`${ADMIN_API}?action=delete_package`, { method: 'POST', body: JSON.stringify({ package_id: Number(btn.dataset.delPkg) }) });
                    toast('Package deleted.');
                    loadPackages();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    function openPackageModal(p = null) {
        const destOptions = (selectedId) => state.destinations.map((d) =>
            `<option value="${d.destination_id}" ${Number(selectedId) === Number(d.destination_id) ? 'selected' : ''}>${esc(d.name)}</option>`
        ).join('');

        const stopRowHtml = (s = {}) => `
            <div class="stop-editor-row">
                <div class="form-grid-2">
                    <div class="form-group"><label>Destination</label><select class="form-control st-dest">${destOptions(s.destination_id)}</select></div>
                    <div class="form-group"><label>Day & Time</label>
                        <div style="display:flex;gap:6px;">
                            <input type="number" min="1" class="form-control st-day" style="width:70px;" value="${esc(s.day_number ?? 1)}" title="Day">
                            <input class="form-control st-time" value="${esc(s.scheduled_time || '9:00 AM')}" placeholder="9:00 AM">
                        </div>
                    </div>
                    <div class="form-group"><label>Activity Title</label><input class="form-control st-title" value="${esc(s.activity_title || '')}" placeholder="Morning Heritage Walk"></div>
                    <div class="form-group"><label>Description</label><input class="form-control st-desc" value="${esc(s.activity_description || '')}" placeholder="Explore the site..."></div>
                </div>
                <button type="button" class="btn btn-danger btn-sm st-remove">Remove Stop</button>
            </div>
        `;

        const initialStops = (p?.stops?.length ? p.stops : [{}]).map(stopRowHtml).join('');
        const body = `
            <form id="modal-pkg-form" class="form-grid-2">
                <div class="form-group form-span-2"><label>Package Title *</label><input name="title" class="form-control" value="${esc(p?.title || '')}" required></div>
                <div class="form-group form-span-2"><label>Subtitle *</label><input name="subtitle" class="form-control" value="${esc(p?.subtitle || '')}" required></div>
                <div class="form-group"><label>Duration (Days)</label><input type="number" min="1" max="14" name="duration_days" class="form-control" value="${esc(p?.duration_days ?? 1)}"></div>
                <div class="form-group"><label>Base Price (PHP)</label><input type="number" step="0.01" min="0" name="base_price" class="form-control" value="${esc(p?.base_price ?? 1850)}"></div>
                <div class="form-group"><label>Budget Tier</label>
                    <select name="budget_tier" class="form-control">
                        ${['Budget', 'Mid-Range', 'Premium', 'Luxury'].map((t) => `<option ${p?.budget_tier === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group"><label>Transport Mode</label>
                    <select name="transport_mode" class="form-control">
                        ${['Tricycle', 'Kalesa', 'Van', 'Mixed'].map((m) => `<option ${p?.transport_mode === m ? 'selected' : ''}>${m}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group"><label>Status</label>
                    <select name="status" class="form-control">
                        <option value="Active" ${(!p || p.status === 'Active') ? 'selected' : ''}>Active</option>
                        <option value="Inactive" ${(p && p.status === 'Inactive') ? 'selected' : ''}>Inactive</option>
                    </select>
                </div>
                <div class="form-group" style="justify-content:center;">
                    <label><input type="checkbox" name="is_featured" ${Number(p?.is_featured) === 1 ? 'checked' : ''}> Feature on Homepage Tour Route</label>
                </div>
                <div class="form-group form-span-2">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                        <label style="margin:0;">Itinerary Stops</label>
                        <button type="button" class="btn btn-outline btn-sm" id="btn-add-stop">+ Add Stop</button>
                    </div>
                    <div id="pkg-stops-container">${initialStops}</div>
                </div>
            </form>
        `;
        openModal(p ? `Edit Package: ${p.title}` : 'Create Tour Package', body, `
            <button class="btn btn-outline" type="button" id="m-cancel">Cancel</button>
            <button class="btn btn-primary" type="button" id="m-save">Save Package</button>
        `);

        const bindRemove = () => {
            document.querySelectorAll('.st-remove').forEach((btn) => {
                btn.onclick = () => btn.closest('.stop-editor-row').remove();
            });
        };
        bindRemove();
        document.getElementById('btn-add-stop').onclick = () => {
            document.getElementById('pkg-stops-container').insertAdjacentHTML('beforeend', stopRowHtml({}));
            bindRemove();
        };

        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('m-save').onclick = async () => {
            const form = document.getElementById('modal-pkg-form');
            const fd = Object.fromEntries(new FormData(form).entries());
            fd.package_id = p ? p.package_id : 0;
            fd.is_featured = form.elements['is_featured'].checked ? 1 : 0;
            fd.stops = Array.from(document.querySelectorAll('#pkg-stops-container .stop-editor-row')).map((row, idx) => ({
                destination_id: Number(row.querySelector('.st-dest').value),
                day_number: Number(row.querySelector('.st-day').value || 1),
                stop_order: idx + 1,
                scheduled_time: row.querySelector('.st-time').value,
                activity_title: row.querySelector('.st-title').value || 'Tour Stop',
                activity_description: row.querySelector('.st-desc').value || '',
            }));
            try {
                await apiFetch(`${ADMIN_API}?action=save_package`, { method: 'POST', body: JSON.stringify(fd) });
                toast('Tour package saved.');
                closeModal();
                loadPackages();
            } catch (e) { toast(e.message, true); }
        };
    }

    // =========================================================================
    // 7. Customers Management
    // =========================================================================
    async function loadCustomers() {
        const search = document.getElementById('customer-search')?.value || '';
        const data = await apiFetch(`${ADMIN_API}?action=list_customers&search=${encodeURIComponent(search)}`);
        const rows = data.customers || [];

        document.getElementById('customers-tbody').innerHTML = rows.map((c) => `
            <tr>
                <td><strong>${esc(c.full_name)}</strong></td>
                <td>${esc(c.email)}</td>
                <td>${esc(c.phone)}</td>
                <td>${esc(c.nationality)}</td>
                <td>${c.bookings_count}</td>
                <td><strong>${peso(c.total_spent)}</strong></td>
                <td><span class="badge b-${esc(c.account_status)}">${esc(c.account_status)}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-edit-cust="${c.customer_id}" type="button">Edit</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="8">No customers found.</td></tr>';

        document.querySelectorAll('[data-edit-cust]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const c = rows.find((item) => Number(item.customer_id) === Number(btn.dataset.editCust));
                openCustomerModal(c);
            });
        });
    }

    function openCustomerModal(c) {
        const body = `
            <form id="modal-cust-form" class="form-grid-2">
                <div class="form-group"><label>Full Name</label><input name="full_name" class="form-control" value="${esc(c.full_name)}"></div>
                <div class="form-group"><label>Phone</label><input name="phone" class="form-control" value="${esc(c.phone)}"></div>
                <div class="form-group"><label>Nationality</label><input name="nationality" class="form-control" value="${esc(c.nationality)}"></div>
                <div class="form-group"><label>Account Status</label>
                    <select name="account_status" class="form-control">
                        ${['Active', 'Suspended', 'Archived'].map((s) => `<option ${c.account_status === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                </div>
            </form>
        `;
        openModal(`Edit Customer: ${c.full_name}`, body, `
            <button class="btn btn-outline" type="button" id="m-cancel">Cancel</button>
            <button class="btn btn-primary" type="button" id="m-save">Update Customer</button>
        `);
        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('m-save').onclick = async () => {
            const fd = Object.fromEntries(new FormData(document.getElementById('modal-cust-form')).entries());
            fd.customer_id = c.customer_id;
            try {
                await apiFetch(`${ADMIN_API}?action=update_customer`, { method: 'POST', body: JSON.stringify(fd) });
                toast('Customer updated.');
                closeModal();
                loadCustomers();
            } catch (e) { toast(e.message, true); }
        };
    }

    // =========================================================================
    // 8. Reviews Moderation
    // =========================================================================
    async function loadReviews() {
        const status = document.getElementById('review-status-filter')?.value || 'All';
        const data = await apiFetch(`${ADMIN_API}?action=list_reviews&status=${encodeURIComponent(status)}`);
        const rows = data.reviews || [];

        document.getElementById('reviews-tbody').innerHTML = rows.map((r) => `
            <tr>
                <td><strong>${esc(r.destination_name)}</strong></td>
                <td>${esc(r.reviewer_name)}<br><small style="color:#6B7280;">${esc(r.reviewer_email)}</small></td>
                <td><span class="rating-pill">${STAR_SVG} ${r.rating} / 5</span></td>
                <td style="max-width:280px;">${esc(r.comment)}</td>
                <td>${esc(String(r.created_at).slice(0, 10))}</td>
                <td><span class="badge b-${esc(r.status)}">${esc(r.status)}</span></td>
                <td class="actions-cell">
                    ${r.status !== 'Approved' ? `<button class="btn btn-success btn-sm" data-mod-rev="${r.review_id}" data-mod-st="Approved" type="button">Approve</button>` : ''}
                    ${r.status !== 'Hidden' ? `<button class="btn btn-outline btn-sm" data-mod-rev="${r.review_id}" data-mod-st="Hidden" type="button">Hide</button>` : ''}
                    <button class="btn btn-danger btn-sm" data-del-rev="${r.review_id}" type="button">Delete</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="7">No reviews found.</td></tr>';

        document.querySelectorAll('[data-mod-rev]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                try {
                    await apiFetch(`${ADMIN_API}?action=moderate_review`, {
                        method: 'POST',
                        body: JSON.stringify({ review_id: Number(btn.dataset.modRev), status: btn.dataset.modSt }),
                    });
                    toast(`Review set to ${btn.dataset.modSt}.`);
                    loadReviews();
                } catch (e) { toast(e.message, true); }
            });
        });
        document.querySelectorAll('[data-del-rev]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Permanently delete this review?')) return;
                try {
                    await apiFetch(`${ADMIN_API}?action=delete_review`, { method: 'POST', body: JSON.stringify({ review_id: Number(btn.dataset.delRev) }) });
                    toast('Review deleted.');
                    loadReviews();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    // =========================================================================
    // 9. Announcements CMS
    // =========================================================================
    async function loadAnnouncements() {
        const data = await apiFetch(`${ADMIN_API}?action=list_announcements`);
        const rows = data.announcements || [];

        document.getElementById('announcements-tbody').innerHTML = rows.map((a) => `
            <tr>
                <td><strong>${esc(a.title)}</strong></td>
                <td><span class="badge b-${esc(a.type)}">${esc(a.type)}</span></td>
                <td style="max-width:300px;">${esc(a.message)}</td>
                <td>${esc(a.start_date || 'Always')} → ${esc(a.end_date || 'Open')}</td>
                <td><span class="badge ${Number(a.is_active) === 1 ? 'b-Active' : 'b-Inactive'}">${Number(a.is_active) === 1 ? 'Active' : 'Draft'}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-edit-ann="${a.announcement_id}" type="button">Edit</button>
                    <button class="btn btn-danger btn-sm" data-del-ann="${a.announcement_id}" type="button">Delete</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="6">No announcements yet.</td></tr>';

        document.querySelectorAll('[data-edit-ann]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const a = rows.find((item) => Number(item.announcement_id) === Number(btn.dataset.editAnn));
                openAnnouncementModal(a);
            });
        });
        document.querySelectorAll('[data-del-ann]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!confirm('Delete this announcement?')) return;
                try {
                    await apiFetch(`${ADMIN_API}?action=delete_announcement`, { method: 'POST', body: JSON.stringify({ announcement_id: Number(btn.dataset.delAnn) }) });
                    toast('Announcement deleted.');
                    loadAnnouncements();
                } catch (e) { toast(e.message, true); }
            });
        });
    }

    function openAnnouncementModal(a = null) {
        const body = `
            <form id="modal-ann-form" class="form-grid-2">
                <div class="form-group"><label>Title *</label><input name="title" class="form-control" value="${esc(a?.title || '')}" required></div>
                <div class="form-group"><label>Type</label>
                    <select name="type" class="form-control">
                        ${['Info', 'Advisory', 'Promo', 'Event'].map((t) => `<option ${a?.type === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                </div>
                <div class="form-group form-span-2"><label>Message *</label><textarea name="message" class="form-control" required>${esc(a?.message || '')}</textarea></div>
                <div class="form-group"><label>Start Date</label><input type="date" name="start_date" class="form-control" value="${esc(a?.start_date || '')}"></div>
                <div class="form-group"><label>End Date</label><input type="date" name="end_date" class="form-control" value="${esc(a?.end_date || '')}"></div>
                <div class="form-group form-span-2">
                    <label><input type="checkbox" name="is_active" ${(!a || Number(a.is_active) === 1) ? 'checked' : ''}> Active (Display live on Public Portal)</label>
                </div>
            </form>
        `;
        openModal(a ? 'Edit Announcement' : 'New Announcement', body, `
            <button class="btn btn-outline" type="button" id="m-cancel">Cancel</button>
            <button class="btn btn-primary" type="button" id="m-save">Save Announcement</button>
        `);
        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('m-save').onclick = async () => {
            const form = document.getElementById('modal-ann-form');
            const fd = Object.fromEntries(new FormData(form).entries());
            fd.announcement_id = a ? a.announcement_id : 0;
            fd.is_active = form.elements['is_active'].checked ? 1 : 0;
            try {
                await apiFetch(`${ADMIN_API}?action=save_announcement`, { method: 'POST', body: JSON.stringify(fd) });
                toast('Announcement saved.');
                closeModal();
                loadAnnouncements();
            } catch (e) { toast(e.message, true); }
        };
    }

    // =========================================================================
    // 10. Admin Accounts & RBAC Management
    // =========================================================================
    async function loadAdmins() {
        const data = await apiFetch(`${ADMIN_API}?action=list_admins`);
        const rows = data.admins || [];
        state.roles = data.roles || [];

        document.getElementById('admins-tbody').innerHTML = rows.map((a) => `
            <tr>
                <td><strong>${esc(a.username)}</strong></td>
                <td>${esc(a.full_name)}</td>
                <td>${esc(a.email)}</td>
                <td><span class="badge b-Info">${esc(a.role_name)}</span></td>
                <td>${esc(a.last_login_at || 'Never')}</td>
                <td><span class="badge b-${esc(a.status)}">${esc(a.status)}</span></td>
                <td class="actions-cell">
                    <button class="btn btn-primary btn-sm" data-edit-adm="${a.admin_id}" type="button">Edit</button>
                </td>
            </tr>
        `).join('');

        document.querySelectorAll('[data-edit-adm]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const a = rows.find((item) => Number(item.admin_id) === Number(btn.dataset.editAdm));
                openAdminModal(a);
            });
        });
    }

    function openAdminModal(a = null) {
        const roleOpts = state.roles.map((r) => `<option value="${r.role_id}" ${a && Number(a.role_id) === Number(r.role_id) ? 'selected' : ''}>${esc(r.role_name)}</option>`).join('');
        const body = `
            <form id="modal-adm-form" class="form-grid-2">
                <div class="form-group"><label>Username *</label><input name="username" class="form-control" value="${esc(a?.username || '')}" required></div>
                <div class="form-group"><label>Full Name *</label><input name="full_name" class="form-control" value="${esc(a?.full_name || '')}" required></div>
                <div class="form-group"><label>Email *</label><input type="email" name="email" class="form-control" value="${esc(a?.email || '')}" required></div>
                <div class="form-group"><label>Role *</label><select name="role_id" class="form-control">${roleOpts}</select></div>
                <div class="form-group"><label>${a ? 'Reset Password (leave blank to keep)' : 'Password * (min 6 chars)'}</label><input type="password" name="password" class="form-control" ${a ? '' : 'required'}></div>
                <div class="form-group"><label>Status</label>
                    <select name="status" class="form-control">
                        ${['Active', 'Inactive', 'Suspended'].map((s) => `<option ${a?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                </div>
            </form>
        `;
        openModal(a ? `Edit Admin: ${a.username}` : 'Create Admin Account', body, `
            <button class="btn btn-outline" type="button" id="m-cancel">Cancel</button>
            <button class="btn btn-primary" type="button" id="m-save">Save Admin</button>
        `);
        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('m-save').onclick = async () => {
            const fd = Object.fromEntries(new FormData(document.getElementById('modal-adm-form')).entries());
            fd.admin_id = a ? a.admin_id : 0;
            try {
                await apiFetch(`${ADMIN_API}?action=save_admin`, { method: 'POST', body: JSON.stringify(fd) });
                toast('Admin account saved.');
                closeModal();
                loadAdmins();
            } catch (e) { toast(e.message, true); }
        };
    }

    // =========================================================================
    // 11. Reports & Analytics
    // =========================================================================
    async function loadReports() {
        const data = await apiFetch(`${ADMIN_API}?action=reports`);

        document.getElementById('rep-monthly-tbody').innerHTML = (data.monthly_revenue || []).map((r) => `
            <tr>
                <td><strong>${esc(r.revenue_month)}</strong></td>
                <td>${r.total_bookings}</td>
                <td style="color:#059669;font-weight:700;">${peso(r.paid_revenue)}</td>
                <td>${peso(r.pending_revenue)}</td>
                <td>${peso(r.refunded_amount)}</td>
            </tr>
        `).join('') || '<tr><td colspan="5">No revenue data yet.</td></tr>';

        document.getElementById('rep-payment-tbody').innerHTML = (data.by_payment_method || []).map((r) => `
            <tr>
                <td><strong>${esc(r.payment_method)}</strong></td>
                <td>${r.tx_count}</td>
                <td><strong>${peso(r.paid_total)}</strong></td>
                <td>${peso(r.pending_total)}</td>
            </tr>
        `).join('') || '<tr><td colspan="4">No payment data yet.</td></tr>';

        document.getElementById('rep-budget-tbody').innerHTML = (data.by_budget_tier || []).map((r) => `
            <tr>
                <td><strong>${esc(r.budget_tier)}</strong></td>
                <td>${r.bookings_count}</td>
                <td>${peso(r.avg_booking_value)}</td>
                <td><strong>${peso(r.gross_value)}</strong></td>
            </tr>
        `).join('') || '<tr><td colspan="4">No booking data yet.</td></tr>';

        document.getElementById('rep-dest-tbody').innerHTML = (data.destination_performance || []).map((r) => `
            <tr>
                <td><strong>${esc(r.name)}</strong></td>
                <td>${esc(r.category_name)}</td>
                <td><span class="rating-pill">${STAR_SVG} ${esc(r.avg_rating)}</span></td>
                <td>${r.approved_reviews}</td>
                <td><strong>${r.total_bookings}</strong></td>
            </tr>
        `).join('') || '<tr><td colspan="5">No destination metrics yet.</td></tr>';
    }

    // =========================================================================
    // Bootstrap Event Listeners
    // =========================================================================
    document.addEventListener('DOMContentLoaded', () => {
        // Login Form
        document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const errBox = document.getElementById('login-error');
            const btn = document.getElementById('login-submit-btn');
            errBox.classList.remove('show');
            btn.disabled = true;
            btn.textContent = 'Signing in...';
            try {
                const data = await apiFetch(`${AUTH_API}?action=login`, {
                    method: 'POST',
                    body: JSON.stringify({
                        username: document.getElementById('login-username').value.trim(),
                        password: document.getElementById('login-password').value,
                    }),
                });
                toast(data.message);
                showDashboardShell(data.admin, data.csrf_token);
            } catch (err) {
                errBox.textContent = err.message;
                errBox.classList.add('show');
            } finally {
                btn.disabled = false;
                btn.textContent = 'Sign In to Dashboard';
            }
        });

        // Logout
        document.getElementById('logout-btn').addEventListener('click', async () => {
            try { await apiFetch(`${AUTH_API}?action=logout`, { method: 'POST' }); } catch {}
            showLogin();
            toast('Signed out.');
        });

        // Sidebar navigation
        document.querySelectorAll('#sidebar-nav .nav-item').forEach((btn) => {
            btn.addEventListener('click', () => switchPanel(btn.dataset.panel));
        });

        // Mobile sidebar toggle
        document.getElementById('mobile-menu-btn').addEventListener('click', () => {
            document.getElementById('admin-sidebar').classList.toggle('open');
        });

        // Refresh button
        document.getElementById('refresh-panel-btn').addEventListener('click', () => loadPanelData(state.activePanel));

        // Filter & Search Listeners
        document.getElementById('booking-status-filter').addEventListener('change', loadBookings);
        document.getElementById('booking-search').addEventListener('input', loadBookings);
        document.getElementById('payment-status-filter').addEventListener('change', loadPayments);
        document.getElementById('customer-search').addEventListener('input', loadCustomers);
        document.getElementById('review-status-filter').addEventListener('change', loadReviews);

        // Add buttons
        document.getElementById('btn-add-destination').addEventListener('click', () => openDestinationModal(null));
        document.getElementById('btn-add-hotel').addEventListener('click', () => openHotelModal(null));
        document.getElementById('btn-add-package').addEventListener('click', () => openPackageModal(null));
        document.getElementById('btn-add-announcement').addEventListener('click', () => openAnnouncementModal(null));
        document.getElementById('btn-add-admin').addEventListener('click', () => openAdminModal(null));

        // Modal close
        document.getElementById('modal-close-btn').addEventListener('click', closeModal);
        document.getElementById('admin-modal').addEventListener('click', (e) => {
            if (e.target.id === 'admin-modal') closeModal();
        });

        checkSession();
    });
})();
