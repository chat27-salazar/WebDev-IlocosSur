/**
 * Ilocos Sur 6-Step Trip Planner & Transactional Booking Controller
 * Fetches live Destinations, Hotels, and Packages from MySQL and submits to booking_handler.php.
 */
(function () {
    'use strict';

    const PUBLIC_API = '../backend/api/public_api.php';
    const BOOKING_API = '../backend/api/booking_handler.php';

    const catalog = {
        destinations: [],
        hotels: [],
        packages: [],
    };

    const formData = {
        travelerType: '',
        groupSize: 1,
        startDate: '',
        duration: 3,
        destinations: [], // array of destination_id integers
        budget: '',
        packageId: null,
        generatedDays: {},
    };

    let currentStep = 1;
    const totalSteps = 6;

    const escapeHtml = (str) => {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : String(str);
        return div.innerHTML;
    };

    const formatPeso = (val) => `₱${parseFloat(val || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    function showToast(msg) {
        const el = document.getElementById('planner-toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        setTimeout(() => el.classList.remove('show'), 2600);
    }

    function showStepError(msg) {
        const el = document.getElementById('step-error-msg');
        if (!el) return;
        if (!msg) {
            el.classList.remove('show');
            el.textContent = '';
            return;
        }
        el.textContent = msg;
        el.classList.add('show');
    }

    // =========================================================================
    // 1. Load Live Destinations, Hotels & Optional Preselected Tour Package
    // =========================================================================
    async function loadCatalog() {
        const destGrid = document.getElementById('dest-grid');
        try {
            const res = await fetch(`${PUBLIC_API}?action=bootstrap`);
            const data = await res.json();
            if (!res.ok || data.status !== 'success') {
                throw new Error(data.message || 'Could not load catalog.');
            }
            catalog.destinations = data.destinations || [];
            catalog.hotels = data.hotels || [];
            catalog.packages = data.tour_packages || [];

            renderDestinationChoices();
            populateHotelDropdown();
            applyPackageQueryParam();
            recalculateEstimate();
        } catch (err) {
            console.error('Catalog load failed:', err);
            if (destGrid) {
                destGrid.innerHTML = `<div style="grid-column:1/-1;color:#991B1B;background:#FEF2F2;padding:14px;border-radius:12px;font-size:13px;">Unable to load destinations from database. Make sure PHP and MySQL are running. (${escapeHtml(err.message)})</div>`;
            }
        }
    }

    function renderDestinationChoices() {
        const destGrid = document.getElementById('dest-grid');
        if (!destGrid) return;
        destGrid.innerHTML = catalog.destinations.map((place) => {
            const selected = formData.destinations.includes(Number(place.destination_id));
            const feeText = parseFloat(place.entrance_fee) > 0 ? `₱${parseFloat(place.entrance_fee)}` : 'Free';
            return `
                <div class="dest-card ${selected ? 'selected' : ''}" data-dest-id="${place.destination_id}">
                    <span class="dest-card-badge">${escapeHtml(place.badge_label)} · ${feeText}</span>
                    <img src="${escapeHtml(place.image_url)}" onerror="this.src='https://placehold.co/400x300'" alt="${escapeHtml(place.name)}">
                    <div class="dest-card-title">${escapeHtml(place.name)}</div>
                </div>
            `;
        }).join('');
    }

    function populateHotelDropdown() {
        const select = document.getElementById('hotel-select');
        if (!select) return;
        const opts = [
            '<option value="">Select Hotel</option>',
            '<option value="Not Available (N/A)" data-id="" data-price="0">Not Available (N/A) — No Hotel Needed</option>',
            ...catalog.hotels.map((h) => `
                <option value="${escapeHtml(h.name)}" data-id="${h.hotel_id}" data-price="${h.price_per_night}">
                    ${escapeHtml(h.name)} (${escapeHtml(h.tier)} · ₱${Number(h.price_per_night).toLocaleString('en-PH')}/night)
                </option>
            `),
            '<option value="Other" data-id="" data-price="2500">Other / Own Preferred Hotel</option>',
        ];
        select.innerHTML = opts.join('');
    }

    function applyPackageQueryParam() {
        const params = new URLSearchParams(window.location.search);
        const pkgId = parseInt(params.get('package_id') || '0', 10);
        if (!pkgId) return;
        const pkg = catalog.packages.find((p) => Number(p.package_id) === pkgId);
        if (!pkg) return;

        formData.packageId = Number(pkg.package_id);
        formData.duration = Math.max(2, Math.min(7, Number(pkg.duration_days) || 3));
        formData.budget = pkg.budget_tier || 'Mid-Range';
        formData.destinations = [...new Set((pkg.stops || []).map((s) => Number(s.destination_id)))];

        // Highlight duration & budget cards
        document.querySelectorAll('#duration-grid .duration-card').forEach((c) => {
            c.classList.toggle('selected', Number(c.dataset.value) === formData.duration);
        });
        document.querySelectorAll('#budget-grid .option-card').forEach((c) => {
            c.classList.toggle('selected', c.dataset.value === formData.budget);
        });
        renderDestinationChoices();
        showToast(`Loaded package: ${pkg.title}`);
    }

    // =========================================================================
    // 2. Step Validation & UI State Sync
    // =========================================================================
    function validateCurrentStep() {
        showStepError('');
        if (currentStep === 1 && !formData.travelerType) {
            showStepError('Please select who you are traveling with (Solo, Couple, Family, or Group).');
            return false;
        }
        if (currentStep === 3 && formData.destinations.length === 0) {
            showStepError('Please select at least one Ilocos Sur destination to include in your itinerary.');
            return false;
        }
        if (currentStep === 4 && !formData.budget) {
            showStepError('Please choose a budget range so we can tailor your itinerary and cost estimate.');
            return false;
        }
        return true;
    }

    function syncPlannerToBookingForm() {
        const form = document.getElementById('booking-form');
        if (!form) return;

        form.elements['travelers_count'].value = formData.groupSize;
        form.elements['hotel_guests'].value = formData.groupSize;

        if (formData.startDate) {
            form.elements['departure_date'].value = formData.startDate;
            const start = new Date(formData.startDate + 'T00:00:00');
            const end = new Date(start);
            end.setDate(end.getDate() + Number(formData.duration || 3));
            const endStr = end.toISOString().slice(0, 10);

            if (form.elements['trip_type'].value !== 'One-way') {
                form.elements['return_date'].value = endStr;
            }
            form.elements['check_in'].value = formData.startDate;
            form.elements['check_out'].value = endStr;
        }
        recalculateEstimate();
    }

    function updateUI() {
        showStepError('');
        document.querySelectorAll('.step-content').forEach((el, index) => {
            el.classList.toggle('active', index + 1 === currentStep);
        });

        document.querySelectorAll('.progress-step').forEach((el, index) => {
            const stepNum = index + 1;
            el.classList.toggle('active', stepNum === currentStep);
            el.classList.toggle('completed', stepNum < currentStep);
            const circle = el.querySelector('.step-circle');
            circle.innerHTML = stepNum < currentStep ? '✓' : stepNum;
        });

        const fillWidth = ((currentStep - 1) / (totalSteps - 1)) * 100;
        document.getElementById('progress-fill').style.width = `calc(${fillWidth}% - 40px)`;
        document.getElementById('btn-prev').style.visibility = currentStep === 1 ? 'hidden' : 'visible';

        const actionsContainer = document.getElementById('footer-actions');
        const indicator = document.getElementById('step-indicator');

        if (currentStep === 4) {
            indicator.style.display = 'block';
            indicator.textContent = 'Step 4 of 6';
            actionsContainer.innerHTML = `
                <button class="btn-action green" id="btn-generate" type="button">
                    Generate Itinerary <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>
                </button>
            `;
            document.getElementById('btn-generate').addEventListener('click', () => {
                if (validateCurrentStep()) generateItinerary();
            });
        } else if (currentStep === 5) {
            indicator.style.display = 'block';
            indicator.textContent = 'Step 5 of 6';
            actionsContainer.innerHTML = `
                <button class="btn-action btn-outline" style="margin-right: 12px; color: #1A2332; display: inline-flex;" id="btn-start-over" type="button">Start Over</button>
                <button class="btn-action" style="display: inline-flex;" id="btn-book" type="button">Continue to Booking <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg></button>
            `;
            document.getElementById('btn-start-over').addEventListener('click', () => {
                currentStep = 1;
                updateUI();
            });
            document.getElementById('btn-book').addEventListener('click', () => {
                currentStep = 6;
                syncPlannerToBookingForm();
                updateUI();
            });
        } else if (currentStep === 6) {
            indicator.style.display = 'none';
            actionsContainer.innerHTML = `
                <button type="submit" form="booking-form" class="btn-action green" style="display: inline-flex; width: 100%; justify-content: center;" id="btn-confirm-book">Confirm Booking & Pay</button>
            `;
        } else {
            indicator.style.display = 'block';
            indicator.textContent = `Step ${currentStep} of 6`;
            actionsContainer.innerHTML = `
                <button class="btn-action" id="btn-next" type="button">
                    Next Step <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>
                </button>
            `;
            document.getElementById('btn-next').addEventListener('click', () => {
                if (validateCurrentStep() && currentStep < totalSteps) {
                    currentStep++;
                    updateUI();
                }
            });
        }

        document.getElementById('modal-body').scrollTop = 0;
    }

    // =========================================================================
    // 3. Dynamic Multi-Day Itinerary Generator (Step 5)
    // =========================================================================
    function generateItinerary() {
        currentStep = 5;
        updateUI();

        const dur = Number(formData.duration || 3);
        const typeLabel = formData.travelerType || 'Explorer';
        const bud = formData.budget || 'Mid-Range';

        document.getElementById('it-pills').innerHTML = `
            <div class="itinerary-pill">${escapeHtml(typeLabel)} · ${formData.groupSize} pax</div>
            <div class="itinerary-pill">${dur} Days</div>
            <div class="itinerary-pill">${escapeHtml(bud)}</div>
            <div class="itinerary-pill">${formData.destinations.length} Destinations</div>
        `;
        document.getElementById('it-title').textContent = `Your ${dur}-Day Ilocos Sur Itinerary`;

        const selectedObjects = formData.destinations
            .map((id) => catalog.destinations.find((d) => Number(d.destination_id) === Number(id)))
            .filter(Boolean);

        const diningByBudget = {
            Budget: 'Local carinderia & Plaza Burgos empanada stalls',
            'Mid-Range': 'Authentic Ilocano restaurant (bagnet, pinakbet & poqui-poqui)',
            Premium: 'Curated heritage house dining along Vigan',
            Luxury: 'Private chef Ilocano tasting experience',
        };

        const days = {};
        for (let d = 1; d <= dur; d++) {
            days[d] = [
                {
                    time: '7:30 AM',
                    color: 'orange',
                    title: d === 1 ? 'Welcome Breakfast in Vigan City' : `Day ${d} Morning Ilocano Breakfast`,
                    location: 'Vigan City Heritage District',
                    tip: `Recommended (${bud}): ${diningByBudget[bud] || diningByBudget['Mid-Range']}`,
                },
            ];
        }

        const slots = ['9:30 AM', '1:30 PM', '3:30 PM', '5:00 PM'];
        selectedObjects.forEach((dest, idx) => {
            const dayNum = (idx % dur) + 1;
            const slotIdx = Math.floor(idx / dur) % slots.length;
            const feeTxt = parseFloat(dest.entrance_fee) > 0 ? `Entrance: ₱${parseFloat(dest.entrance_fee)}` : 'Free Admission';
            days[dayNum].push({
                time: slots[slotIdx],
                color: slotIdx % 2 === 0 ? 'blue' : 'green',
                title: `Explore ${dest.name}`,
                location: `${dest.municipality} · ${dest.opening_hours}`,
                tip: `${dest.short_description} (${feeTxt})`,
            });
        });

        for (let d = 1; d <= dur; d++) {
            if (days[d].length === 1) {
                days[d].push({
                    time: '10:30 AM',
                    color: 'blue',
                    title: 'Leisurely Souvenir & Heritage Walk',
                    location: 'Calle Crisologo & Pagburnayan',
                    tip: 'Browse handwoven Abel Iloko textiles and handcrafted clay burnay jars.',
                });
            }
            days[d].push({
                time: '6:30 PM',
                color: 'orange',
                title: d === dur ? 'Farewell Dinner & Pasalubong Shopping' : 'Sunset Stroll & Dinner',
                location: 'Plaza Salcedo / Vigan City',
                tip: 'Catch the dancing fountain show at Plaza Salcedo in the evening.',
            });
        }

        formData.generatedDays = days;

        const daySelector = document.getElementById('day-selector');
        daySelector.innerHTML = Array.from({ length: dur }, (_, i) => `
            <div class="day-pill ${i === 0 ? 'active' : ''}" data-day="${i + 1}">Day ${i + 1}</div>
        `).join('');

        daySelector.querySelectorAll('.day-pill').forEach((pill) => {
            pill.addEventListener('click', () => {
                daySelector.querySelectorAll('.day-pill').forEach((p) => p.classList.remove('active'));
                pill.classList.add('active');
                renderDayTimeline(Number(pill.dataset.day));
            });
        });

        renderDayTimeline(1);
    }

    function renderDayTimeline(dayNum) {
        const container = document.getElementById('timeline-container');
        const items = formData.generatedDays[dayNum] || [];
        const clockSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
        const pinSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';
        container.innerHTML = items.map((item) => `
            <div class="timeline-item">
                <div class="timeline-icon ${escapeHtml(item.color)}">${clockSvg}</div>
                <div class="timeline-content">
                    <div class="timeline-header">
                        <h3 class="timeline-title">${escapeHtml(item.title)}</h3>
                        <span class="timeline-time">${escapeHtml(item.time)}</span>
                    </div>
                    <div class="timeline-location">${pinSvg} ${escapeHtml(item.location)}</div>
                    <div class="timeline-tip">${escapeHtml(item.tip)}</div>
                </div>
            </div>
        `).join('');
    }

    // =========================================================================
    // 4. Real-Time Cost Estimator & Conditional Fields (Step 6)
    // =========================================================================
    function recalculateEstimate() {
        const form = document.getElementById('booking-form');
        if (!form) return;

        const travelers = Math.max(1, parseInt(form.elements['travelers_count'].value || formData.groupSize || 1, 10));
        const duration = Math.max(1, Number(formData.duration || 3));
        const budget = formData.budget || 'Mid-Range';

        const tierDailyBase = { Budget: 600, 'Mid-Range': 1100, Premium: 1800, Luxury: 3000 };
        const tourCost = (tierDailyBase[budget] || 1100) * duration * Math.max(1, Math.ceil(travelers / 2));

        let entranceTotal = 0;
        formData.destinations.forEach((id) => {
            const d = catalog.destinations.find((item) => Number(item.destination_id) === Number(id));
            if (d) entranceTotal += parseFloat(d.entrance_fee || 0) * travelers;
        });

        const hotelSelect = document.getElementById('hotel-select');
        const selectedOpt = hotelSelect?.options[hotelSelect.selectedIndex];
        const hotelVal = hotelSelect?.value || '';
        const hasHotel = hotelVal !== '' && hotelVal !== 'Not Available (N/A)';

        let accCost = 0;
        let nights = 0;
        if (hasHotel) {
            const ci = form.elements['check_in'].value;
            const co = form.elements['check_out'].value;
            if (ci && co && co > ci) {
                nights = Math.max(1, Math.round((new Date(co) - new Date(ci)) / 86400000));
            } else {
                nights = Math.max(1, duration - 1);
            }
            const baseNight = parseFloat(selectedOpt?.dataset.price || 2500);
            const roomMult = { Standard: 1.0, Deluxe: 1.35, Suite: 1.85 };
            const mult = roomMult[form.elements['room_type'].value] || 1.0;
            accCost = Math.round(baseNight * mult * nights * 100) / 100;
        }

        const insYes = form.elements['travel_insurance'].value === 'Yes';
        const insCost = insYes ? 350 * travelers : 0;
        const total = tourCost + entranceTotal + accCost + insCost;

        const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        setTxt('est-tour', formatPeso(tourCost));
        setTxt('est-entrance', formatPeso(entranceTotal));
        setTxt('est-hotel', hasHotel ? `${formatPeso(accCost)} (${nights} night${nights > 1 ? 's' : ''})` : '₱0.00 (None)');
        setTxt('est-insurance', formatPeso(insCost));
        setTxt('est-total', formatPeso(total));
    }

    function toggleConditionalFields() {
        const form = document.getElementById('booking-form');
        if (!form) return;

        // Return date optional for One-way
        const isOneWay = form.elements['trip_type'].value === 'One-way';
        form.elements['return_date'].required = !isOneWay;

        // Hotel fields optional if N/A
        const hotelVal = form.elements['hotel_name'].value;
        const noHotel = hotelVal === 'Not Available (N/A)';
        ['room_type', 'check_in', 'check_out', 'hotel_guests'].forEach((name) => {
            form.elements[name].required = !noHotel;
            form.elements[name].disabled = noHotel;
        });

        recalculateEstimate();
    }

    // =========================================================================
    // 5. Event Binding & Transactional Submission
    // =========================================================================
    document.addEventListener('DOMContentLoaded', () => {
        document.getElementById('btn-prev').addEventListener('click', () => {
            if (currentStep > 1) {
                currentStep--;
                updateUI();
            }
        });

        const setupSingleSelect = (gridId, dataKey) => {
            const grid = document.getElementById(gridId);
            grid.addEventListener('click', (e) => {
                const card = e.target.closest('.option-card') || e.target.closest('.duration-card');
                if (!card) return;
                Array.from(grid.children).forEach((c) => c.classList.remove('selected'));
                card.classList.add('selected');
                formData[dataKey] = dataKey === 'duration' ? Number(card.dataset.value) : card.dataset.value;
                showStepError('');
            });
        };

        setupSingleSelect('traveler-type-grid', 'travelerType');
        setupSingleSelect('duration-grid', 'duration');
        setupSingleSelect('budget-grid', 'budget');

        // Multi-select Destinations
        document.getElementById('dest-grid').addEventListener('click', (e) => {
            const card = e.target.closest('.dest-card');
            if (!card) return;
            const destId = Number(card.dataset.destId);
            card.classList.toggle('selected');
            if (card.classList.contains('selected')) {
                if (!formData.destinations.includes(destId)) formData.destinations.push(destId);
            } else {
                formData.destinations = formData.destinations.filter((id) => id !== destId);
            }
            showStepError('');
        });

        // Group size +/-
        const valEl = document.getElementById('group-size-val');
        document.getElementById('btn-minus').addEventListener('click', () => {
            if (formData.groupSize > 1) {
                formData.groupSize--;
                valEl.textContent = formData.groupSize;
            }
        });
        document.getElementById('btn-plus').addEventListener('click', () => {
            if (formData.groupSize < 30) {
                formData.groupSize++;
                valEl.textContent = formData.groupSize;
            }
        });

        document.getElementById('start-date').addEventListener('change', (e) => {
            formData.startDate = e.target.value;
        });

        // Copy itinerary share button
        const shareBtn = document.getElementById('btn-share-itinerary');
        if (shareBtn) {
            shareBtn.addEventListener('click', async () => {
                const lines = [`My ${formData.duration}-Day Ilocos Sur Itinerary (${formData.travelerType}, ${formData.budget})`];
                Object.entries(formData.generatedDays).forEach(([day, items]) => {
                    lines.push(`\nDay ${day}:`);
                    items.forEach((it) => lines.push(`- ${it.time}: ${it.title} (${it.location})`));
                });
                try {
                    await navigator.clipboard.writeText(lines.join('\n'));
                    showToast('Itinerary copied to clipboard!');
                } catch {
                    showToast('Ready to print or share your itinerary!');
                }
            });
        }

        // Booking form live listeners
        const bookingForm = document.getElementById('booking-form');
        ['trip_type', 'hotel_name', 'room_type', 'check_in', 'check_out', 'travelers_count', 'travel_insurance'].forEach((name) => {
            bookingForm.elements[name]?.addEventListener('change', toggleConditionalFields);
        });

        // Submit Booking
        bookingForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            showStepError('');

            // Client-side date sanity checks
            const dep = bookingForm.elements['departure_date'].value;
            const ret = bookingForm.elements['return_date'].value;
            const tripType = bookingForm.elements['trip_type'].value;
            if (tripType !== 'One-way' && ret && dep && ret < dep) {
                showStepError('Return date must be on or after your departure date.');
                return;
            }
            const hotelVal = bookingForm.elements['hotel_name'].value;
            if (hotelVal && hotelVal !== 'Not Available (N/A)') {
                const ci = bookingForm.elements['check_in'].value;
                const co = bookingForm.elements['check_out'].value;
                if (ci && co && co <= ci) {
                    showStepError('Hotel check-out date must be after your check-in date.');
                    return;
                }
            }

            const submitBtn = document.getElementById('btn-confirm-book');
            submitBtn.disabled = true;
            submitBtn.innerHTML = 'Saving Reservation...';

            try {
                const data = new FormData(bookingForm);
                const payload = Object.fromEntries(data.entries());

                const hotelSelect = document.getElementById('hotel-select');
                const selectedOpt = hotelSelect?.options[hotelSelect.selectedIndex];

                payload.planner_travelerType = formData.travelerType || 'Solo';
                payload.planner_groupSize = formData.groupSize;
                payload.planner_duration = formData.duration;
                payload.planner_budget = formData.budget || 'Mid-Range';
                payload.planner_destinations = formData.destinations; // Send clean array of IDs!
                payload.package_id = formData.packageId;
                payload.hotel_id = selectedOpt?.dataset.id || null;

                const response = await fetch(BOOKING_API, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });

                const resultText = await response.text();
                let result;
                try {
                    result = JSON.parse(resultText);
                } catch {
                    throw new Error('Server returned an unexpected response. Verify PHP/MySQL is running.');
                }

                if (!response.ok || result.status !== 'success') {
                    throw new Error(result.message || 'Failed to save booking.');
                }

                // Populate Success Modal with real references
                document.getElementById('success-ref').textContent = result.booking_reference;
                document.getElementById('success-txn').textContent = result.transaction_ref;
                document.getElementById('success-total').textContent = formatPeso(result.total_amount);

                const successModal = document.getElementById('success-modal');
                successModal.style.display = 'flex';
                setTimeout(() => { successModal.style.opacity = '1'; }, 10);
            } catch (error) {
                console.error('Booking error:', error);
                showStepError('Booking failed: ' + error.message);
            } finally {
                submitBtn.disabled = false;
                submitBtn.innerHTML = 'Confirm Booking & Pay';
            }
        });

        updateUI();
        loadCatalog();
    });
})();
