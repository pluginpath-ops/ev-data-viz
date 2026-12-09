import { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import { withVehicleFigures } from '../utils/vehicleFigures';
import { withInheritance, variantLinkPlan } from '../utils/vehicleInheritance';
import { listedFor, isListedVehicle } from '../utils/vehicleListing';
import { withPlatforms } from '../utils/platforms';
import { toPreconditioned } from '../utils/runPreconditioning';
import { toChargerClass } from '../utils/runChargerClass';
import { toChargerCurrent } from '../utils/chargerCurrentClass';
import { mayHaveComposite, staleComposites, storedComposites } from '../utils/compositeCurve';

/** Vehicles rebuilt at once by Admin → Rebuild composites. Enough to overlap
 *  the round trips; few enough not to flood the database with writes. */
const REBUILD_CONCURRENCY = 4;

// The vehicle fields that decide which charging tests come down a lineage to
// it and at what scale (migration 086, utils/lineageCharging.js).
const LINEAGE_FIELDS = ['spec_source_vehicle_id', 'battery_revision', 'capacity_factor'];
const defaultOf = (key) => ({ battery_revision: false, capacity_factor: 1 })[key] ?? null;
import { dataService } from '../services/DataService';
import { applyDefaultRun, clearDefaultRuns, isCompositeRun } from '../utils/runUtils';
import { toSessionRow, sessionFor } from '../utils/testSessions';
import { isListed, poolOf } from '../utils/runListing';
import { createWriteGuard } from '../utils/writeGuard';
import { passDown } from '../utils/vehicleDeletion';
import { withPointCount } from '../utils/runPoints';
import { chargingLineage, lineageInheritors } from '../utils/lineageCharging';

const AppContext = createContext(null);

export function AppProvider({ children }) {
    const [vehicles, setVehicles] = useState([]);
    const [selectedVehicles, setSelectedVehicles] = useState([]);
    // Every explicit selection write notes itself here, so initializeApp's
    // restore from localStorage can tell it was overtaken — a link's v=/r= is
    // applied as loading ends, and a second init still in flight must not land
    // on top of it with the selection it read before the link. utils/writeGuard.
    const selectionWrites = useRef(null);
    if (!selectionWrites.current) selectionWrites.current = createWriteGuard();
    const [tags, setTags] = useState([]);
    const [user, setUser] = useState(null);
    const [userRole, setUserRole] = useState(null); // 'admin'|'contributor'|'user'|null
    const [emailOptIn, setEmailOptInState] = useState(null); // boolean, or null when unknown
    const [loading, setLoading] = useState(true);
    const [headerImageUrl, setHeaderImageUrl] = useState('');
    const [appNotification, setAppNotification] = useState(null); // { message, type: 'error'|'success', action?: { label, onClick } }
    const [specCustomFieldSuggestions, setSpecCustomFieldSuggestions] = useState({}); // { [category]: Set<normalizedKey> }
    const [specVouches, setSpecVouches] = useState({});   // { [vehicleId]: { count, myVouch } }
    const [runVotes, setRunVotes] = useState({});          // { [runId]: { vouch, flag, myVote } }
    const [units, setUnits] = useState(() => localStorage.getItem('evbench_units') || 'imperial');
    const [manufacturers, setManufacturers] = useState([]);
    // Platforms (#318). `platformsAvailable` is false until migration 072 is
    // applied; the pickers and columns then stay out of the way.
    const [platforms, setPlatforms] = useState([]);
    const [platformsAvailable, setPlatformsAvailable] = useState(false);
    const [testSessions, setTestSessions] = useState([]);
    const [chartHelp, setChartHelp] = useState({});        // { [chart_key]: row } — "About this chart" copy
    const [performanceCounts, setPerformanceCounts] = useState({}); // { [vehicleId]: {accel, braking} } — card badges

    const toggleUnits = () => setUnits(u => {
        const next = u === 'imperial' ? 'metric' : 'imperial';
        localStorage.setItem('evbench_units', next);
        return next;
    });

    const showError   = (message) => setAppNotification({ message, type: 'error' });
    const showSuccess = (message) => setAppNotification({ message, type: 'success' });
    // A success with one thing to take back: the banner draws `action` as a button.
    const showUndoable = (message, label, onClick) => setAppNotification({ message, type: 'success', action: { label, onClick } });
    const clearNotification = () => setAppNotification(null);

    // ── Access logging helpers ────────────────────────────────────────────────
    const isRlsViolation = (err) =>
        err?.message?.includes('row-level security') ||
        err?.code === 'PGRST301' ||
        err?.code === '42501';

    const logIfUnauthorized = (operation, resourceType, resourceId, err) => {
        if (isRlsViolation(err)) {
            dataService.logAccessAttempt({
                operation,
                resourceType,
                resourceId: String(resourceId ?? ''),
                errorCode:    err.code,
                errorMessage: err.message,
            });
        }
    };

    useEffect(() => {
        initializeApp();
    }, []);

    // Refresh only the vehicles list (no loading spinner, no full re-init).
    // Used after spec-link add/delete so inherited runs rebuild without a page flash.
    async function softRefreshVehicles() {
        const vehiclesData = await dataService.getVehicles();
        setVehicles(vehiclesData);
        return vehiclesData;
    }

    async function initializeApp() {
        setLoading(true);
        const selectionStamp = selectionWrites.current.stamp();
        await dataService.initialize();
        setUser(dataService.user);
        setUserRole(dataService.role);
        setEmailOptInState(dataService.emailOptIn ?? null);

        // These queries are independent of one another. Awaiting them in sequence
        // cost ~900ms of round-trip latency on a warm load — six of the seven
        // return under 4KB, so the time was almost entirely waiting, not transfer.
        // Keep them in one Promise.all; adding a new startup query below this line
        // rather than inside it silently reintroduces the waterfall.
        const [
            vehiclesData,
            selectedIds,
            tagsData,
            siteSettings,
            manufacturersData,
            chartHelpData,
            sessionsData,
            perfCounts,
            platformsData,
        ] = await Promise.all([
            dataService.getVehicles(),
            dataService.getSelectedVehicles(),
            dataService.useSupabase ? dataService.getTags() : [],
            dataService.getSiteSettings(),
            dataService.useSupabase ? dataService.getManufacturers() : [],
            dataService.useSupabase ? dataService.getChartHelp() : {},
            dataService.useSupabase ? dataService.getTestSessions() : [],
            // One extra query, kept out of getVehicles so a missing performance table
            // can never take the vehicles list down with it.
            dataService.useSupabase ? dataService.getPerformanceRunCounts() : {},
            // Kept from taking the app down, like the performance counts: a
            // platform list that fails to load is a missing column, not an outage.
            dataService.getPlatforms().catch(() => ({ platforms: [], available: false })),
        ]);

        // Derive custom field name suggestions from all vehicles' specs._custom objects
        const suggestions = {};
        for (const vehicle of vehiclesData) {
            if (!vehicle.specs) continue;
            for (const [cat, catData] of Object.entries(vehicle.specs)) {
                if (!catData?._custom) continue;
                if (!suggestions[cat]) suggestions[cat] = new Set();
                for (const key of Object.keys(catData._custom)) {
                    suggestions[cat].add(key);
                }
            }
        }
        setSpecCustomFieldSuggestions(suggestions);

        setVehicles(vehiclesData);
        if (!selectionWrites.current.wroteSince(selectionStamp)) setSelectedVehicles(selectedIds);
        setTags(tagsData);
        setManufacturers(manufacturersData);
        setTestSessions(sessionsData);
        setChartHelp(chartHelpData);
        setPerformanceCounts(perfCounts);
        setPlatforms(platformsData.platforms);
        setPlatformsAvailable(platformsData.available);
        setHeaderImageUrl(siteSettings.header_image_url || '');
        setLoading(false);
    }

    const toggleVehicleSelection = async (vehicleId) => {
        const newSelection = selectedVehicles.includes(vehicleId)
            ? selectedVehicles.filter(id => id !== vehicleId)
            : [...selectedVehicles, vehicleId];

        selectionWrites.current.note();
        setSelectedVehicles(newSelection);
        await dataService.setSelectedVehicles(newSelection);
    };

    const removeVehicleSelection = async (vehicleId) => {
        const newSelection = selectedVehicles.filter(id => id !== vehicleId);
        selectionWrites.current.note();
        setSelectedVehicles(newSelection);
        await dataService.setSelectedVehicles(newSelection);
    };

    const clearAllSelections = async () => {
        selectionWrites.current.note();
        setSelectedVehicles([]);
        await dataService.setSelectedVehicles([]);
    };

    // Replace the entire selection at once (used by URL restore)
    const setVehicleSelection = async (vehicleIds) => {
        selectionWrites.current.note();
        setSelectedVehicles(vehicleIds);
        await dataService.setSelectedVehicles(vehicleIds);
    };

    const addVehicle = async (vehicle) => {
        try {
            const newVehicle = await dataService.addVehicle(vehicle);
            // API response has manufacturer_id but not the joined manufacturer object —
            // attach it from the already-loaded list so the card renders correctly.
            if (newVehicle.manufacturer_id && !newVehicle.manufacturer) {
                const mfg = manufacturers.find(m => m.id === newVehicle.manufacturer_id);
                if (mfg) newVehicle.manufacturer = mfg;
            }
            setVehicles(prev => [...prev, newVehicle]);
        } catch (error) {
            logIfUnauthorized('add_vehicle', 'vehicle', null, error);
            showError('Error adding vehicle: ' + error.message);
        }
    };

    const updateVehicle = async (vehicleId, updates) => {
        // The edit form always sends the lineage fields; only a change to one
        // re-resolves what this vehicle and its variants inherit.
        const before = vehicles.find(v => v.id === vehicleId);
        const lineageChanged = LINEAGE_FIELDS.some(k => k in updates
            && String(updates[k] ?? defaultOf(k)) !== String(before?.[k] ?? defaultOf(k)));
        try {
            await dataService.updateVehicle(vehicleId, updates);
            setVehicles(prev => prev.map(v => {
                if (v.id !== vehicleId) return v;
                const updated = { ...v, ...updates };
                // Re-attach manufacturer object when manufacturer_id changes so the
                // card and filters reflect the new brand without a full page refresh.
                if ('manufacturer_id' in updates) {
                    updated.manufacturer = manufacturers.find(m => m.id === updates.manufacturer_id) ?? null;
                }
                return updated;
            }));
            if (lineageChanged) await reresolveLineage(vehicleId);
            return true;
        } catch (error) {
            logIfUnauthorized('update_vehicle', 'vehicle', vehicleId, error);
            showError('Error updating vehicle: ' + error.message);
            // Reported here, and returned, so a caller chaining writes — Data
            // Checks moving a value between columns — can stop at the first failure.
            return false;
        }
    };

    // ── Platforms (#318) ──────────────────────────────────────────────────────

    const savePlatform = async (row) => {
        try {
            const saved = await dataService.savePlatform(row);
            setPlatforms(prev => [...prev.filter(p => p.id !== saved.id), saved]
                .sort((a, b) => a.name.localeCompare(b.name)));
            return saved;
        } catch (error) {
            // 23505: the unique index on (kind, lower(name)).
            showError('Platform not saved: ' + (error.code === '23505' ? 'a platform of that kind with that name already exists.' : error.message));
            throw error;
        }
    };

    const deletePlatform = async (id) => {
        try {
            await dataService.deletePlatform(id);
            setPlatforms(prev => prev.filter(p => p.id !== id));
            // The foreign key has unlinked its vehicles; say the same here.
            setVehicles(prev => prev.map(v => ({
                ...v,
                mechanical_platform_id: Number(v.mechanical_platform_id) === id ? null : v.mechanical_platform_id,
                electrical_platform_id: Number(v.electrical_platform_id) === id ? null : v.electrical_platform_id,
            })));
            showSuccess('Platform deleted. Its vehicles are unlinked from it.');
        } catch (error) {
            showError('Platform not deleted: ' + error.message);
            throw error;
        }
    };

    const platformsById = useMemo(() => new Map(platforms.map(p => [Number(p.id), p])), [platforms]);

    const reorderVehicles = async (sortUpdates) => {
        try {
            await dataService.updateVehicleSortOrders(sortUpdates);
            setVehicles(prev => prev.map(v => {
                const u = sortUpdates.find(u => u.id === v.id);
                return u ? { ...v, sort_order: u.sort_order } : v;
            }));
        } catch (error) {
            logIfUnauthorized('reorder_vehicles', 'vehicle', null, error);
            showError('Error reordering vehicles: ' + error.message);
        }
    };

    const duplicateVehicle = async (vehicleId) => {
        try {
            const newVehicle = await dataService.duplicateVehicle(vehicleId, vehicles);
            // Refresh vehicles list without setLoading(true) — initializeApp() would unmount VehiclesView
            // and wipe the edit modal's local state before it can open.
            dataService.getVehicles().then(setVehicles).catch(() => {});
            return newVehicle;
        } catch (error) {
            showError('Error duplicating vehicle: ' + error.message);
        }
    };

    /**
     * A new vehicle that inherits everything from `sourceId`: specs, tests,
     * color, photo and tags. The counterpart of Copy, which writes its own
     * duplicates of all of them. Returns the new vehicle for the edit form, where
     * the curator names it and sets only what differs.
     */
    const createVariant = async (sourceId) => {
        try {
            const source = vehicles.find(v => v.id === sourceId);
            if (!source) throw new Error('Vehicle not found');
            const newVehicle = await dataService.createVariant(source, variantLinkPlan(source));
            // Its own composites, from the tests it now inherits. It is not in
            // state yet, but at birth it resolves to its source's platforms and
            // specs, so the source's visible copy stands in for the voltage class.
            const resolved = visibleVehiclesRef.current.find(v => v.id === sourceId);
            if (resolved && isContributor) {
                const lineage = chargingLineage(
                    { id: newVehicle.id, spec_source_vehicle_id: sourceId }, new Map(vehicles.map(v => [v.id, v])));
                await dataService.rebuildComposites({ ...resolved, id: newVehicle.id }, lineage)
                    .catch(error => showError('Composite curves not built for the variant: ' + error.message));
            }
            // Same refresh as Copy, for the same reason: no setLoading, or the
            // edit form unmounts before it opens.
            dataService.getVehicles().then(setVehicles).catch(() => {});
            return newVehicle;
        } catch (error) {
            logIfUnauthorized('create_variant', 'vehicle', sourceId, error);
            showError('Error creating variant: ' + error.message);
        }
    };

    const deleteVehicle = async (vehicleId) => {
        // Its tests go, and the spec links reading them with them: whoever
        // inherited one has a composite to rebuild. Worked out before the delete.
        const ownRunIds = (vehicles.find(v => v.id === vehicleId)?.runs || [])
            .filter(r => !r._inherited && r.kind === 'charging').map(r => r.id);
        const inheritors = inheritorsOf(ownRunIds).filter(id => id !== vehicleId);
        try {
            await dataService.deleteVehicle(vehicleId);
            // The same pass-down the database just did, so the variants show what
            // the deleted source said without a refetch.
            const fleet = passDown(vehicles, vehicleId);
            setVehicles(prev => passDown(prev, vehicleId));
            setSelectedVehicles(prev => prev.filter(id => id !== vehicleId));
            if (inheritors.length) await Promise.all(inheritors.map(id => refreshComposites(id, { fleet })));
        } catch (error) {
            logIfUnauthorized('delete_vehicle', 'vehicle', vehicleId, error);
            showError('Error deleting vehicle: ' + error.message);
        }
    };

    // ── Composite curves (#313) ───────────────────────────────────────────────
    //
    // A vehicle's composites are stored runs built from its charging tests, so
    // any write to one of those tests has to rebuild them, or every chart and
    // the vehicle table go on drawing the old mean. Rebuilt AFTER the write
    // lands — DataService re-reads the runs itself, since state has not caught
    // up yet — and only the composite rows are swapped into state.
    //
    // The vehicle comes from visibleVehicles, through a ref: it carries the
    // resolved platforms and specs the voltage class needs, which the raw
    // `vehicles` state does not.
    //
    // Inherited tests feed a composite too, so the net is wider than "this
    // vehicle's tests": a write to a test also rebuilds every vehicle that
    // inherits it (refreshCompositesAround), and adding, re-scaling or removing
    // a spec link — or deleting the vehicle a link reads from — rebuilds the
    // vehicle on the other end.
    const visibleVehiclesRef = useRef([]);

    /**
     * Vehicles that read `runIds` through a spec link, or down their lineage
     * (migration 086) — every variant below a charging test's owner that no
     * battery revision cuts off.
     */
    const inheritorsOf = (runIds) => {
        const ids = new Set([].concat(runIds).map(String));
        const viaLinks = vehicles
            .filter(v => (v.spec_links || []).some(l => ids.has(String(l.source_run_id))))
            .map(v => v.id);
        const owners = vehicles
            .filter(v => (v.runs || []).some(r => !r._inherited && r.kind === 'charging' && ids.has(String(r.id))))
            .map(v => v.id);
        return [...new Set([...viaLinks, ...owners.flatMap(id => lineageInheritors(id, vehicles))])];
    };

    /**
     * After a charging test of `vehicleId` is added: the variants below it show
     * it on a re-read, and their composites take it in. Inherited runs are
     * built in DataService, so a re-read rather than an optimistic copy.
     */
    const refreshLineageHeirs = async (vehicleId, heirs = lineageInheritors(vehicleId, vehicles)) => {
        if (!heirs.length) return;
        await Promise.all(heirs.map(id => refreshComposites(id)));
        await softRefreshVehicles();
    };

    /**
     * A vehicle's source, battery revision or capacity factor changed: what it
     * and every variant below it inherit is different now. Re-read, then
     * rebuild their composites against the fleet as it now stands.
     */
    const reresolveLineage = async (vehicleId) => {
        const fleet = await softRefreshVehicles();
        const affected = [vehicleId, ...lineageInheritors(vehicleId, fleet)];
        await Promise.all(affected.map(id => refreshComposites(id, { fleet })));
    };

    /** Whether a write to this run can change its vehicle's composites. */
    const feedsComposites = (vehicleId, runId, kind) => {
        if (kind === 'charging') return true;
        const run = vehicles.find(v => v.id === vehicleId)?.runs?.find(r => r.id === runId);
        return !!run && run.kind === 'charging' && !isCompositeRun(run);
    };

    // `fleet` is the vehicles to walk the lineage through, when state has not
    // caught up with a write that changed it (reresolveLineage). The second
    // argument is an object so `ids.map(refreshComposites)` (index) is harmless.
    const refreshComposites = async (vehicleId, { fleet = vehicles } = {}) => {
        if (!isContributor) return;
        const vehicle = visibleVehiclesRef.current.find(v => v.id === vehicleId);
        if (!vehicle) return;
        try {
            const raw = fleet.find(v => v.id === vehicleId) ?? vehicle;
            const lineage = chargingLineage(raw, new Map(fleet.map(v => [v.id, v])));
            const runs = await dataService.rebuildComposites(vehicle, lineage);
            if (!runs) return;
            const composites = storedComposites({ runs });
            setVehicles(prev => prev.map(v => v.id !== vehicleId ? v : {
                ...v,
                runs: [...(v.runs || []).filter(r => !isCompositeRun(r) || r._inherited), ...composites],
            }));
        } catch (error) {
            logIfUnauthorized('rebuild_composites', 'vehicle', vehicleId, error);
            showError('Composite curves not rebuilt: ' + error.message);
        }
    };

    /**
     * Rebuild the composites of a test's own vehicle and of every vehicle that
     * inherits it. `inheritors` is passed when the caller had to work it out
     * BEFORE the write — a delete takes the spec links with it.
     */
    const refreshCompositesAround = (vehicleId, runId, inheritors = inheritorsOf(runId)) =>
        Promise.all([...new Set([vehicleId, ...inheritors])].map(refreshComposites));

    /** The charging run a spec link reads, wherever it lives in state. */
    const chargingSource = (runId) => vehicles.flatMap(v => v.runs || [])
        .find(r => !r._inherited && String(r.id) === String(runId) && r.kind === 'charging');

    /**
     * Rebuild vehicles' composites (Admin → Data checks): the first fill after
     * migration 077, and after COMPOSITE_VERSION changes.
     *
     * By default only what needs it: a vehicle whose stored composites are all
     * current is skipped. One that could have a composite but has none stored
     * is always rebuilt — it may never have been built, or its tests may
     * support none (one per charger class), and only a rebuild can tell.
     * `all` forces every vehicle.
     *
     * REBUILD_CONCURRENCY vehicles at a time: each rebuild is a handful of
     * round trips, and one after another they were most of the wait.
     */
    const rebuildAllComposites = async ({ onProgress, all = false } = {}) => {
        const todo = visibleVehiclesRef.current.filter(v => {
            const stored = storedComposites(v);
            if (!mayHaveComposite(v) && !stored.length) return false;
            return all || !stored.length || staleComposites(v).length > 0;
        });
        let rebuilt = 0, failed = 0, done = 0, next = 0;
        const byId = new Map(vehicles.map(v => [v.id, v]));
        const worker = async () => {
            while (next < todo.length) {
                const v = todo[next++];
                try { await dataService.rebuildComposites(v, chargingLineage(v, byId)); rebuilt++; }
                catch (error) { failed++; console.warn('[composites] not rebuilt for vehicle', v.id, error?.message ?? error); }
                onProgress?.({ done: ++done, total: todo.length });
            }
        };
        await Promise.all(Array.from({ length: Math.min(REBUILD_CONCURRENCY, todo.length) }, worker));
        if (rebuilt > 0) await softRefreshVehicles();
        return { checked: todo.length, rebuilt, failed };
    };

    // ── Copy run to a different vehicle ───────────────────────────────────────

    const copyRunToVehicle = async (sourceVehicleId, run, targetVehicleId) => {
        try {
            const newRun = await dataService.copyRunToVehicle(run, targetVehicleId);
            setVehicles(prev => prev.map(v =>
                v.id === targetVehicleId
                    ? { ...v, runs: [...(v.runs || []), newRun] }
                    : v
            ));
            showSuccess(`Test copied to ${vehicles.find(v => v.id === targetVehicleId)?.name || 'vehicle'}`);
            if (run.kind === 'charging') {
                await refreshComposites(targetVehicleId);
                await refreshLineageHeirs(targetVehicleId);
            }
        } catch (error) {
            logIfUnauthorized('copy_run', 'run', null, error);
            showError('Error copying test: ' + error.message);
        }
    };

    // ── Move run to a different vehicle ───────────────────────────────────────

    /**
     * A test moves up the lineage (or anywhere): its composites change on both
     * ends, and on every variant that reads it, before or after. The heirs are
     * worked out on the fleet as it stood, then again on the one re-read after
     * the write, so a vehicle that gains the test and one that loses it are both
     * rebuilt.
     */
    const moveRunToVehicle = async (sourceVehicleId, run, targetVehicleId) => {
        const feeds = feedsComposites(sourceVehicleId, run.id);
        const before = feeds ? inheritorsOf(run.id) : [];
        try {
            await dataService.moveRunToVehicle(run.id, targetVehicleId);
            const fleet = await softRefreshVehicles();
            showSuccess(`Test moved to ${vehicles.find(v => v.id === targetVehicleId)?.name || 'vehicle'}`);
            if (!feeds) return;
            const after = [targetVehicleId, ...lineageInheritors(targetVehicleId, fleet)];
            const affected = new Set([sourceVehicleId, ...before, ...after]);
            await Promise.all([...affected].map(id => refreshComposites(id, { fleet })));
        } catch (error) {
            logIfUnauthorized('move_run', 'run', run.id, error);
            showError('Error moving test: ' + error.message);
        }
    };

    const duplicateRun = async (vehicleId, runId) => {
        try {
            const vehicle = vehicles.find(v => v.id === vehicleId);
            const run = vehicle?.runs.find(r => r.id === runId);
            if (!run) throw new Error('Run not found');
            const newRun = await dataService.duplicateRun(vehicleId, run);
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, runs: [...(v.runs || []), newRun] }
                    : v
            ));
            if (feedsComposites(vehicleId, runId)) {
                await refreshComposites(vehicleId);
                await refreshLineageHeirs(vehicleId);
            }
        } catch (error) {
            logIfUnauthorized('duplicate_run', 'run', runId, error);
            showError('Error duplicating run: ' + error.message);
        }
    };

    const addRun = async (vehicleId, run) => {
        try {
            const newRun = await dataService.addRun(vehicleId, run);
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, runs: [...(v.runs || []), newRun] }
                    : v
            ));
            if (newRun?.kind === 'charging') {
                await refreshComposites(vehicleId);
                await refreshLineageHeirs(vehicleId);
            }
            return vehicleId;
        } catch (error) {
            logIfUnauthorized('add_run', 'run', null, error);
            showError('Error adding run: ' + error.message);
        }
    };

    const updateRun = async (vehicleId, runId, updates) => {
        // Decided BEFORE the write: a test switched from charging to range no
        // longer feeds a composite afterwards, but its leaving changes them.
        const feeds = feedsComposites(vehicleId, runId, updates.kind);
        const inheritors = feeds ? inheritorsOf(runId) : [];
        const heirs = feeds ? lineageInheritors(vehicleId, vehicles) : [];
        try {
            await dataService.updateRun(vehicleId, runId, updates);
            // Convert the camelCase editFormData keys back to the snake_case keys that
            // the rest of the UI expects (matching what Supabase returns on next load).
            const toNum = (v) => (v === '' || v == null) ? null : Number(v);
            const normalized = {};
            for (const [k, v] of Object.entries(updates)) {
                switch (k) {
                    case 'kind':            normalized.kind               = v;         break;
                    case 'softwareVersion': normalized.software_version   = v;         break;
                    case 'startSoc':        normalized.start_soc          = toNum(v);  break;
                    case 'endSoc':          normalized.end_soc            = toNum(v);  break;
                    case 'speedMph':        normalized.speed_mph          = toNum(v);  break;
                    case 'rain':            normalized.rain               = v || null; break;
                    case 'rainSharePct':    normalized.rain_share_pct     = toNum(v);  break;
                    case 'avgSpeedMph':     normalized.avg_speed_mph      = toNum(v);  break;
                    case 'driveTimeMin':    normalized.drive_time_min     = toNum(v);  break;
                    case 'distanceMiles':   normalized.distance_miles     = toNum(v);  break;
                    case 'energyKwh':       normalized.energy_kwh         = toNum(v);  break;
                    case 'chargeEnergyKwh': normalized.charge_energy_kwh  = toNum(v);  break;
                    case 'temperatureF':    normalized.temperature_f      = toNum(v);  break;
                    case 'speedBasis':     normalized.speed_basis       = v || null; break;
                    case 'preconditioned':  normalized.preconditioned     = toPreconditioned(v); break;
                    case 'chargerVoltageClass': normalized.charger_voltage_class = toChargerClass(v); break;
                    case 'chargerCurrentClass': normalized.charger_current_class_a = toChargerCurrent(v); break;
                    case 'altitudeFt':      normalized.altitude_ft       = toNum(v);  break;
                    case 'elevationGainFt': normalized.elevation_gain_ft  = toNum(v);  break;
                    case 'windSpeedMph':    normalized.avg_wind_speed_mph = toNum(v);  break;
                    case 'sourceUrl':       normalized.source_url         = v;         break;
                    default:                normalized[k] = v;                         break;
                }
            }
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, runs: v.runs.map(r => r.id === runId ? { ...r, ...normalized } : r) }
                    : v
            ));
            if (feeds) await refreshCompositesAround(vehicleId, runId, inheritors);
            // Its lineage copies carry its name, date and kind.
            if (heirs.length) await softRefreshVehicles();
        } catch (error) {
            logIfUnauthorized('update_run', 'run', runId, error);
            showError('Error updating run: ' + error.message);
        }
    };

    // runId is the run whose default is being cleared. Without it this cleared
    // every run of the vehicle, so clearing the default range test also cleared
    // the default charging run — the two are independent since migration 046.
    // ── Test sessions ─────────────────────────────────────────────────────────
    //
    // Assignment runs from the RUN's side: a run picks its session, exactly like
    // it picks a manufacturer. The multi-vehicle case — four cars round one loop
    // — then needs no multi-vehicle UI at all: it emerges when several runs
    // choose the same session.

    const createTestSession = async (fields) => {
        try {
            const row = await dataService.createTestSession(fields);
            setTestSessions(prev => [row, ...prev]);
            return row;
        } catch (error) {
            logIfUnauthorized('create_test_session', 'test_session', null, error);
            showError('Error creating session: ' + error.message);
            return null;
        }
    };

    const updateTestSession = async (id, changes) => {
        try {
            await dataService.updateTestSession(id, changes);
            setTestSessions(prev => prev.map(s => s.id === id ? { ...s, ...toSessionRow(changes) } : s));
        } catch (error) {
            logIfUnauthorized('update_test_session', 'test_session', id, error);
            showError('Error updating session: ' + error.message);
        }
    };

    const deleteTestSession = async (id) => {
        try {
            await dataService.deleteTestSession(id);
            setTestSessions(prev => prev.filter(s => s.id !== id));
            // runs.session_id is ON DELETE SET NULL; mirror that locally.
            setVehicles(prev => prev.map(v => ({
                ...v,
                runs: (v.runs || []).map(r => r.session_id === id ? { ...r, session_id: null } : r),
            })));
        } catch (error) {
            logIfUnauthorized('delete_test_session', 'test_session', id, error);
            showError('Error deleting session: ' + error.message);
        }
    };

    const setRunsSession = async (runIds, sessionId) => {
        const ids = (Array.isArray(runIds) ? runIds : [runIds]).filter(Boolean);
        try {
            await dataService.setRunsSession(ids, sessionId);
            const idSet = new Set(ids.map(String));
            setVehicles(prev => prev.map(v => ({
                ...v,
                runs: (v.runs || []).map(r =>
                    idSet.has(String(r.id)) ? { ...r, session_id: sessionId ?? null } : r),
            })));
        } catch (error) {
            logIfUnauthorized('set_run_session', 'run', ids[0] ?? null, error);
            showError('Error assigning session: ' + error.message);
        }
    };

    const clearDefaultRun = async (vehicleId, runId = null) => {
        try {
            await dataService.clearDefaultRun(vehicleId, runId);
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, runs: clearDefaultRuns(v.runs, runId) }
                    : v
            ));
        } catch (error) {
            logIfUnauthorized('clear_default_run', 'run', null, error);
            showError('Error clearing default run: ' + error.message);
        }
    };

    const setDefaultRun = async (vehicleId, runId) => {
        try {
            await dataService.setDefaultRun(vehicleId, runId);
            // Only the runs of the SAME KIND lose their default. The service has
            // scoped this per kind since #177; the local copy had not, so setting
            // a default range test cleared the default charging run on screen and
            // the two disagreed until a reload.
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId ? { ...v, runs: applyDefaultRun(v.runs, runId) } : v));
        } catch (error) {
            logIfUnauthorized('set_default_run', 'run', runId, error);
            showError('Error setting default run: ' + error.message);
        }
    };

    /**
     * Set the curator's default charging test for a range test, or clear it with
     * null. This is the durable pairing — a chart-session pairing lives only in
     * the URL, so this is what a visitor arriving without one sees.
     */
    const setPairedChargingRun = async (vehicleId, rangeRunId, chargingRunId) => {
        try {
            await dataService.setPairedChargingRun(rangeRunId, chargingRunId);
            setVehicles(prev => prev.map(v =>
                v.id !== vehicleId ? v : {
                    ...v,
                    runs: v.runs.map(r => r.id === rangeRunId
                        ? { ...r, paired_charging_run_id: chargingRunId ? Number(chargingRunId) : null }
                        : r),
                }
            ));
        } catch (error) {
            logIfUnauthorized('set_paired_charging_run', 'run', rangeRunId, error);
            showError('Error saving pairing: ' + error.message);
        }
    };


    const deleteRun = async (vehicleId, runId) => {
        const feeds = feedsComposites(vehicleId, runId);
        // Before the delete: its spec links cascade away with it.
        const inheritors = feeds ? inheritorsOf(runId) : [];
        const heirs = feeds ? lineageInheritors(vehicleId, vehicles) : [];
        try {
            await dataService.deleteRun(vehicleId, runId);
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, runs: v.runs.filter(r => r.id !== runId) }
                    : v
            ));
            if (feeds) await refreshCompositesAround(vehicleId, runId, inheritors);
            if (heirs.length) await softRefreshVehicles();
        } catch (error) {
            logIfUnauthorized('delete_run', 'run', runId, error);
            showError('Error deleting run: ' + error.message);
        }
    };

    const replaceRunData = async (vehicleId, runId, points) => {
        try {
            const result = await dataService.replaceRunData(runId, points);
            // Sync updated field tags and point count back into state
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, runs: v.runs.map(r => r.id === runId
                        ? { ...r, populated_fields: result.populatedFields, dataPointCount: result.rowCount, charge_summary: result.chargeSummary ?? r.charge_summary }
                        : r) }
                    : v
            ));
            // The run's copies elsewhere (inherited tests) hold the old count
            // too, and a chart skips the points request for a test counted at 0.
            setVehicles(prev => withPointCount(prev, runId, result.rowCount));
            if (feedsComposites(vehicleId, runId)) await refreshCompositesAround(vehicleId, runId);
            return result;
        } catch (error) {
            logIfUnauthorized('save_run_data', 'run', runId, error);
            showError('Error saving data: ' + error.message);
            throw error;
        }
    };

    const mergeRunData = async (vehicleId, runId, newDataPoints, joinKey) => {
        try {
            const result = await dataService.mergeRunData(runId, newDataPoints, joinKey);
            // No need to call initializeApp() — run cards don't display data-point
            // values loaded from DB, and ChartView fetches fresh via getRunData().
            // If the service returned updated populated_fields, sync them into state.
            if (result?.populatedFields || result?.chargeSummary) {
                setVehicles(prev => prev.map(v =>
                    v.id === vehicleId
                        ? { ...v, runs: v.runs.map(r => r.id === runId ? {
                            ...r,
                            populated_fields: result.populatedFields ?? r.populated_fields,
                            charge_summary: result.chargeSummary ?? r.charge_summary,
                        } : r) }
                        : v
                ));
            }
            // A merge can take a run from no points to some: the new count goes
            // to the run and its copies, or a chart would keep skipping it.
            if (result?.rowCount != null) setVehicles(prev => withPointCount(prev, runId, result.rowCount));
            if (feedsComposites(vehicleId, runId)) await refreshCompositesAround(vehicleId, runId);
            return result;
        } catch (error) {
            logIfUnauthorized('merge_run_data', 'run', runId, error);
            showError('Error updating run data: ' + error.message);
            throw error; // re-throw so the caller knows it failed
        }
    };

    const exportData = () => {
        const dataStr = JSON.stringify({ vehicles }, null, 2);
        const blob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'ev-data-export.json';
        a.click();
    };

    const importData = (file) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const data = JSON.parse(e.target.result);
                const vehiclesToImport = data.vehicles || [];

                if (dataService.useSupabase && dataService.user) {
                    // Build import plan:
                    // - Vehicle name match → merge into existing (no duplicate vehicle created)
                    // - Run name+date match → suspected duplicate, ask user
                    const plans = [];
                    const suspectedDupLines = [];

                    for (const vehicle of vehiclesToImport) {
                        const existing = vehicles.find(v =>
                            v.name?.toLowerCase() === vehicle.name?.toLowerCase()
                        );
                        const runsToAdd = [];
                        const suspectedDups = [];

                        for (const run of vehicle.runs || []) {
                            const isDup = (existing?.runs || []).some(r =>
                                r.name?.toLowerCase() === run.name?.toLowerCase() &&
                                r.date === run.date
                            );
                            if (isDup) {
                                suspectedDups.push(run);
                                suspectedDupLines.push(`• "${vehicle.name}" → Run "${run.name}" (${run.date || 'no date'})`);
                            } else {
                                runsToAdd.push(run);
                            }
                        }

                        plans.push({ vehicle, existingId: existing?.id || null, isNew: !existing, runsToAdd, suspectedDups });
                    }

                    // Ask about suspected duplicates (name + date match)
                    let addDups = false;
                    if (suspectedDupLines.length > 0) {
                        const msg = `Found ${suspectedDupLines.length} suspected duplicate run(s) (same name & date):\n\n${suspectedDupLines.join('\n')}\n\nAdd suspected duplicates anyway?`;
                        addDups = window.confirm(msg); // OK = add anyway, Cancel = skip
                    }

                    // Execute import
                    let vehiclesImported = 0;
                    let runsImported = 0;

                    for (const plan of plans) {
                        let vehicleId = plan.existingId;
                        if (plan.isNew) {
                            const newVehicle = await dataService.addVehicle(plan.vehicle);
                            vehicleId = newVehicle.id;
                            vehiclesImported++;
                        }
                        const allRuns = addDups
                            ? [...plan.runsToAdd, ...plan.suspectedDups]
                            : plan.runsToAdd;
                        for (const run of allRuns) {
                            await dataService.addRun(vehicleId, run);
                            runsImported++;
                        }
                    }

                    await initializeApp();
                    const dupNote = suspectedDupLines.length > 0
                        ? ` ${suspectedDupLines.length} suspected duplicate(s) ${addDups ? 'added' : 'skipped'}.`
                        : '';
                    showSuccess(`Import complete: ${vehiclesImported} new vehicle(s), ${runsImported} run(s) added.${dupNote}`);
                } else {
                    setVehicles(vehiclesToImport);
                    showSuccess('Data imported successfully!');
                }
            } catch (error) {
                showError('Error importing data: ' + error.message);
            }
        };
        reader.readAsText(file);
    };

    const createTag = async (name) => {
        try {
            const tag = await dataService.createTag(name);
            setTags(prev => [...prev, tag].sort((a, b) => a.name.localeCompare(b.name)));
            return tag;
        } catch (error) {
            logIfUnauthorized('create_tag', 'tag', null, error);
            const message = error.message?.includes('row-level security')
                ? 'Only vehicle owners can create tags.'
                : 'Error creating tag: ' + error.message;
            showError(message);
        }
    };

    const syncVehicleTags = async (vehicleId, tagIds) => {
        try {
            await dataService.syncVehicleTags(vehicleId, tagIds);
            const vehicleTags = tags.filter(t => tagIds.includes(t.id));
            setVehicles(prev => prev.map(v => v.id === vehicleId ? { ...v, tags: vehicleTags } : v));
        } catch (error) {
            logIfUnauthorized('sync_tags', 'vehicle', vehicleId, error);
            showError('Error updating tags: ' + error.message);
        }
    };

    const updateVehicleSpecs = async (vehicleId, specs, specSourceVehicleId = undefined) => {
        try {
            await dataService.updateVehicleSpecs(vehicleId, specs, specSourceVehicleId);
            setVehicles(prev => prev.map(v => {
                if (v.id !== vehicleId) return v;
                const update = { ...v, specs };
                if (specSourceVehicleId !== undefined) {
                    update.spec_source_vehicle_id = specSourceVehicleId ? Number(specSourceVehicleId) : null;
                }
                return update;
            }));
            const before = vehicles.find(v => v.id === vehicleId)?.spec_source_vehicle_id ?? null;
            if (specSourceVehicleId !== undefined && (specSourceVehicleId ? Number(specSourceVehicleId) : null) !== before) {
                await reresolveLineage(vehicleId);
            }
            // Update custom field suggestions with any new keys from the saved specs
            setSpecCustomFieldSuggestions(prev => {
                const next = { ...prev };
                for (const [cat, catData] of Object.entries(specs)) {
                    if (!catData?._custom) continue;
                    const existing = next[cat] ? new Set(next[cat]) : new Set();
                    for (const key of Object.keys(catData._custom)) existing.add(key);
                    next[cat] = existing;
                }
                return next;
            });
            return true;
        } catch (error) {
            logIfUnauthorized('update_specs', 'vehicle', vehicleId, error);
            showError('Error updating specs: ' + error.message);
            return false;
        }
    };

    /**
     * Execute a bulk vehicle import plan (see utils/vehicleImportPlan.js).
     *
     * Runs in dependency order: new manufacturers and tags first, then every
     * vehicle create/update, then specs + tags + inheritance links — so a row
     * may inherit from a vehicle created earlier in the same file.
     *
     * Per-row failures are collected rather than aborting the run; the caller
     * shows them in the import modal.
     */
    const importVehicles = async (plan) => {
        const failures = [];
        let created = 0, updated = 0;

        // 1. Reference data the rows depend on.
        const mfgByName = new Map(manufacturers.map(m => [m.name.toLowerCase(), m]));
        for (const name of plan.summary.newManufacturers) {
            try {
                const mfg = await dataService.addManufacturer(name);
                mfgByName.set(name.toLowerCase(), mfg);
            } catch (error) {
                failures.push({ label: name, message: `Manufacturer: ${error.message}` });
            }
        }

        // Platforms a file names that do not exist yet (#318), by kind and name.
        const platformKey = (kind, name) => `${kind}:${String(name).trim().toLowerCase()}`;
        const newPlatformIds = new Map();
        for (const { kind, name } of plan.summary.newPlatforms ?? []) {
            try {
                const created = await dataService.savePlatform({ kind, name });
                newPlatformIds.set(platformKey(kind, name), created.id);
            } catch (error) {
                failures.push({ label: name, message: `Platform: ${error.message}` });
            }
        }
        /** The platform ids a planned row links, as vehicle columns. */
        const platformColumns = (row) => {
            const out = {};
            for (const [kind, p] of Object.entries(row.platforms ?? {})) {
                const id = p.isNew ? newPlatformIds.get(platformKey(kind, p.name)) : p.id;
                if (id != null) out[`${kind}_platform_id`] = id;
            }
            return out;
        };

        const tagByName = new Map(tags.map(t => [t.name.toLowerCase(), t]));
        for (const name of plan.summary.newTags) {
            try {
                const tag = await dataService.createTag(name);
                tagByName.set(name.toLowerCase(), tag);
            } catch (error) {
                failures.push({ label: name, message: `Tag: ${error.message}` });
            }
        }

        // 2. Create / update the vehicle rows. rowVehicleIds lets pass 3 resolve
        //    inherits_from references that point at rows in this same file.
        const actionable = plan.rows
            .map((row, planIndex) => ({ row, planIndex }))
            .filter(({ row }) => row.action === 'create' || row.action === 'update');
        const rowVehicleIds = new Map(); // plan-row array index → vehicle id
        const done = [];

        for (const { row, planIndex } of actionable) {
            const mfgId = row.manufacturerName
                ? mfgByName.get(row.manufacturerName.toLowerCase())?.id ?? null
                : null;
            try {
                if (row.action === 'create') {
                    const newVehicle = await dataService.addVehicle({
                        ...row.coreWrites,
                        ...(mfgId ? { manufacturer_id: mfgId } : {}),
                        ...platformColumns(row),
                        // Imported vehicles arrive listed. Only a create: an
                        // update never touches an existing vehicle's listing,
                        // so a curator's Unlist survives a re-import.
                        visibility: 'public',
                    });
                    rowVehicleIds.set(planIndex, newVehicle.id);
                    created++;
                } else {
                    const updates = { ...row.coreWrites, ...platformColumns(row) };
                    if (mfgId) updates.manufacturer_id = mfgId;
                    if (Object.keys(updates).length > 0) {
                        // updateVehicle writes every core column, so send the
                        // vehicle's current values for anything not being filled.
                        const current = vehicles.find(v => v.id === row.vehicleId) || {};
                        await dataService.updateVehicle(row.vehicleId, {
                            name: current.name, make: current.make, model: current.model,
                            trim: current.trim, year: current.year, battery: current.battery,
                            range: current.range, power: current.power,
                            ...updates,
                        });
                    }
                    rowVehicleIds.set(planIndex, row.vehicleId);
                    updated++;
                }
                done.push({ row, planIndex });
            } catch (error) {
                logIfUnauthorized('import_vehicle', 'vehicle', row.vehicleId, error);
                failures.push({ label: row.label, message: error.message });
            }
        }

        // 3. Specs, tags and inheritance — all vehicle ids are known by now.
        for (const { row, planIndex } of done) {
            const vehicleId = rowVehicleIds.get(planIndex);
            try {
                if (row.tagNames.length > 0) {
                    const existingIds = (vehicles.find(v => v.id === vehicleId)?.tags || []).map(t => t.id);
                    const newIds = row.tagNames
                        .map(name => tagByName.get(name.toLowerCase())?.id)
                        .filter(id => id != null);
                    await dataService.syncVehicleTags(vehicleId, [...new Set([...existingIds, ...newIds])]);
                }

                const parentId = row.inherit
                    ? (row.inherit.vehicleId ?? rowVehicleIds.get(row.inherit.rowIndex) ?? null)
                    : undefined;
                if (row.needsSpecWrite) {
                    await dataService.updateVehicleSpecs(vehicleId, row.mergedSpecs, parentId);
                }
            } catch (error) {
                logIfUnauthorized('import_vehicle_specs', 'vehicle', vehicleId, error);
                failures.push({ label: row.label, message: error.message });
            }
        }

        // Refresh without initializeApp()'s loading flag — that would unmount the
        // import modal before it can show the result.
        const [vehiclesData, tagsData, mfgData, platformsData] = await Promise.all([
            dataService.getVehicles(),
            dataService.useSupabase ? dataService.getTags() : Promise.resolve(tags),
            dataService.useSupabase ? dataService.getManufacturers() : Promise.resolve(manufacturers),
            // An import can create platforms, as it creates brands.
            dataService.getPlatforms().catch(() => ({ platforms, available: platformsAvailable })),
        ]);
        setVehicles(vehiclesData);
        setTags(tagsData);
        setManufacturers(mfgData);
        setPlatforms(platformsData.platforms);

        return { created, updated, failures };
    };

    const uploadVehicleImage = async (vehicleId, renditions) => {
        try {
            const urls = await dataService.uploadVehicleImage(vehicleId, renditions);
            setVehicles(prev => prev.map(v => v.id === vehicleId ? { ...v, ...urls } : v));
            return urls;
        } catch (error) {
            showError('Error uploading image: ' + error.message);
        }
    };

    // A size photo (docs/size-photos-plan.md): saved, then patched into the
    // vehicle's own photos; inheritance resolves the rest on the next render.
    // Rethrows, so the editor keeps the curator's work on a failed save.
    const saveSizePhoto = async (vehicleId, view, save) => {
        try {
            const row = await dataService.saveSizePhoto(vehicleId, view, save);
            setVehicles(prev => prev.map(v => v.id === vehicleId
                ? { ...v, size_photos: { ...(v.size_photos ?? {}), [view]: row } } : v));
            return row;
        } catch (error) {
            logIfUnauthorized('save_size_photo', 'vehicle', vehicleId, error);
            showError('Error saving the size photo: ' + error.message);
            throw error;
        }
    };

    // A vehicle's own copy of the size photo it inherits (SizePhotoSection).
    const copySizePhoto = async (vehicleId, view, from) => {
        try {
            const row = await dataService.copySizePhoto(vehicleId, view, from);
            setVehicles(prev => prev.map(v => v.id === vehicleId
                ? { ...v, size_photos: { ...(v.size_photos ?? {}), [view]: row } } : v));
            return row;
        } catch (error) {
            logIfUnauthorized('copy_size_photo', 'vehicle', vehicleId, error);
            showError('Error copying the size photo: ' + error.message);
            return null;
        }
    };

    const deleteSizePhoto = async (vehicleId, view) => {
        const row = vehicles.find(v => v.id === vehicleId)?.size_photos?.[view];
        try {
            await dataService.deleteSizePhoto(vehicleId, view, row?.original_url ?? null);
            setVehicles(prev => prev.map(v => {
                if (v.id !== vehicleId) return v;
                const { [view]: _gone, ...rest } = v.size_photos ?? {};
                return { ...v, size_photos: rest };
            }));
        } catch (error) {
            logIfUnauthorized('delete_size_photo', 'vehicle', vehicleId, error);
            showError('Error deleting the size photo: ' + error.message);
        }
    };

    const backfillVehicleThumbnails = async (onProgress) => {
        const result = await dataService.backfillVehicleThumbnails(onProgress);
        // Re-read rather than patching locally: the backfill writes rows this
        // context did not touch, and a partial run must not leave the grid
        // claiming thumbnails that were not written.
        if (result.updated > 0) await softRefreshVehicles();
        return result;
    };

    const backfillChargeSummaries = async (opts) => {
        const result = await dataService.backfillChargeSummaries(opts);
        // Re-read, as the thumbnail backfill does: it wrote rows this context
        // never touched, and every vehicle's best is chosen from them.
        if (result.written > 0) await softRefreshVehicles();
        return result;
    };

    const toggleVehicleVisibility = async (vehicleId, newVisibility) => {
        try {
            await dataService.toggleVehicleVisibility(vehicleId, newVisibility);
            // Only update UI after confirmed DB write
            setVehicles(prev => prev.map(v => v.id === vehicleId ? { ...v, visibility: newVisibility } : v));
        } catch (error) {
            logIfUnauthorized('update_visibility', 'vehicle', vehicleId, error);
            showError('Error updating visibility: ' + error.message);
            // Re-sync from DB so the UI doesn't show stale state
            await initializeApp();
        }
    };

    const uploadHeaderImage = async (file) => {
        try {
            const url = await dataService.uploadHeaderImage(file);
            setHeaderImageUrl(url);
            return url;
        } catch (error) {
            showError('Error uploading header image: ' + error.message);
        }
    };

    /**
     * Publish one model constant site-wide, or revert it (value == null).
     *
     * Deliberately not caught here. The knob panel reports the failure beside
     * the knob that failed, and a swallowed error would leave a curator
     * believing they had changed what everyone else sees.
     *
     * Nothing is re-seeded: constants/epa.js resolved at module load, so the
     * new value reaches the math on the next reload — for this admin exactly
     * as for everyone else.
     */
    const publishModelConstant = (key, value) => dataService.setModelConstant(key, value);

    /** Revert every published constant to its compiled default. */
    const clearPublishedConstants = () => dataService.clearModelConstants();

    const importTableauSessions = async (sessions, vehicleMap) => {
        // Deliberately not caught here: the import modal shows the failure, and
        // swallowing it would leave the user staring at a dialog that never
        // finished. The try/catch that only rethrew said nothing.
        const result = await dataService.importTableauSessions(sessions, vehicleMap);
        await initializeApp();
        return result;
    };

    // ── Chart help ("About this chart" copy) ──────────────────────────────────

    const updateChartHelp = async (chartKey, fields) => {
        try {
            const row = await dataService.updateChartHelp(chartKey, fields);
            setChartHelp(prev => ({ ...prev, [chartKey]: row }));
            return row;
        } catch (error) {
            logIfUnauthorized('update_chart_help', 'chart_help', chartKey, error);
            showError('Error saving chart help: ' + error.message);
            throw error;
        }
    };

    // ── Manufacturer CRUD ─────────────────────────────────────────────────────

    const addManufacturer = async (name, country = null) => {
        try {
            const mfg = await dataService.addManufacturer(name, country);
            setManufacturers(prev => [...prev, mfg].sort((a, b) => a.name.localeCompare(b.name)));
            return mfg;
        } catch (error) {
            logIfUnauthorized('add_manufacturer', 'manufacturer', null, error);
            showError('Error adding manufacturer: ' + error.message);
        }
    };

    const updateManufacturer = async (id, updates) => {
        try {
            await dataService.updateManufacturer(id, updates);
            setManufacturers(prev =>
                prev.map(m => m.id === id ? { ...m, ...updates } : m)
                    .sort((a, b) => a.name.localeCompare(b.name))
            );
            // If name changed, keep vehicles' make field in sync
            if (updates.name) {
                setVehicles(prev => prev.map(v =>
                    v.manufacturer?.id === id ? { ...v, manufacturer: { ...v.manufacturer, ...updates }, make: updates.name } : v
                ));
            }
        } catch (error) {
            logIfUnauthorized('update_manufacturer', 'manufacturer', id, error);
            showError('Error updating manufacturer: ' + error.message);
        }
    };

    const deleteManufacturer = async (id) => {
        try {
            await dataService.deleteManufacturer(id);
            setManufacturers(prev => prev.filter(m => m.id !== id));
        } catch (error) {
            logIfUnauthorized('delete_manufacturer', 'manufacturer', id, error);
            showError('Error deleting manufacturer: ' + error.message);
        }
    };

    // ── Brand registry: aliases, merge, corporate parent (#149, #243) ─────────

    const getBrandAliases        = () => dataService.getBrandAliases();
    const getBrandDivisionSummary = () => dataService.getBrandDivisionSummary();
    const getBrandUsageSummary   = () => dataService.getBrandUsageSummary();

    const addBrandAlias = async (manufacturerId, alias, source = 'manual') => {
        try {
            return await dataService.addBrandAlias(manufacturerId, alias, source);
        } catch (error) {
            logIfUnauthorized('add_brand_alias', 'brand_alias', null, error);
            // A duplicate alias is the common failure and is a real answer, not
            // a system fault: the spelling already resolves to some brand, and
            // saying which one is more use than "insert failed".
            showError('Could not add that alias: ' + error.message);
            throw error;
        }
    };

    const deleteBrandAlias = async (id) => {
        try {
            await dataService.deleteBrandAlias(id);
        } catch (error) {
            logIfUnauthorized('delete_brand_alias', 'brand_alias', id, error);
            showError('Error removing alias: ' + error.message);
            throw error;
        }
    };

    /**
     * Fold one brand into another, then reload.
     *
     * A full vehicle reload rather than optimistic state: the merge rewrites
     * `vehicles.make` as well as the FK, across rows this client may never have
     * had in memory, so patching locally would leave the old spelling on screen
     * — the exact symptom the merge exists to remove.
     */
    const mergeManufacturers = async (fromId, intoId) => {
        try {
            await dataService.mergeManufacturers(fromId, intoId);
            setManufacturers(prev => prev.filter(m => m.id !== fromId));
            await softRefreshVehicles();
        } catch (error) {
            logIfUnauthorized('merge_manufacturers', 'manufacturer', fromId, error);
            showError('Error merging brands: ' + error.message);
            throw error;
        }
    };

    // ── Tag maintenance (#149) ────────────────────────────────────────────────

    const updateTag = async (id, name) => {
        try {
            await dataService.updateTag(id, name);
            setTags(prev => prev.map(t => t.id === id ? { ...t, name } : t)
                                .sort((a, b) => a.name.localeCompare(b.name)));
            // Tags are denormalized onto each vehicle for the cards, so a rename
            // has to reach them too or the old label survives until a reload.
            setVehicles(prev => prev.map(v => ({
                ...v,
                tags: (v.tags || []).map(t => t.id === id ? { ...t, name } : t),
            })));
        } catch (error) {
            logIfUnauthorized('update_tag', 'tag', id, error);
            showError('Error renaming tag: ' + error.message);
            throw error;
        }
    };

    const deleteTag = async (id) => {
        try {
            await dataService.deleteTag(id);
            setTags(prev => prev.filter(t => t.id !== id));
            setVehicles(prev => prev.map(v => ({
                ...v,
                tags: (v.tags || []).filter(t => t.id !== id),
            })));
        } catch (error) {
            logIfUnauthorized('delete_tag', 'tag', id, error);
            showError('Error deleting tag: ' + error.message);
            throw error;
        }
    };

    const mergeTags = async (fromId, intoId) => {
        try {
            await dataService.mergeTags(fromId, intoId);
            setTags(prev => prev.filter(t => t.id !== fromId));
            await softRefreshVehicles();
        } catch (error) {
            logIfUnauthorized('merge_tags', 'tag', fromId, error);
            showError('Error merging tags: ' + error.message);
            throw error;
        }
    };

    // ── Spec link CRUD ────────────────────────────────────────────────────────

    // Spec links require a full reload because buildInheritedRuns() is a two-pass
    // operation inside DataService — optimistic state cannot replicate it cheaply.
    const addSpecLink = async ({ targetVehicleId, sourceRunId, efficiencyFactor, capacityFactor, notes }) => {
        try {
            await dataService.addSpecLink({ targetVehicleId, sourceRunId, efficiencyFactor, capacityFactor, notes });
            await softRefreshVehicles();
            if (chargingSource(sourceRunId)) await refreshComposites(targetVehicleId);
        } catch (error) {
            logIfUnauthorized('add_spec_link', 'spec_link', null, error);
            showError('Error adding spec link: ' + error.message);
            throw error;
        }
    };

    const updateSpecLink = async (linkId, changes, targetVehicleId = null) => {
        try {
            await dataService.updateSpecLink(linkId, changes, targetVehicleId);
            await softRefreshVehicles();
            // The capacity factor scales every kW an inherited test contributes;
            // the efficiency factor reaches only distance, which no composite reads.
            const link = vehicles.flatMap(v => v.spec_links || []).find(l => l.id === linkId);
            if ('capacityFactor' in changes && link && chargingSource(link.source_run_id)) {
                await refreshComposites(link.target_vehicle_id);
            }
        } catch (error) {
            logIfUnauthorized('update_spec_link', 'spec_link', linkId, error);
            showError('Error updating spec link: ' + error.message);
            throw error;
        }
    };

    /**
     * Change one inherited test on one vehicle: its factors, or whether it is
     * the vehicle's DEF. A test that came down the lineage has no link of its
     * own until now, so the first change writes one — an override of that test
     * here, which removing puts back to the lineage's reading.
     */
    const overrideInheritedRun = async (run, changes, targetVehicleId) => {
        if (run._specLinkId != null) return updateSpecLink(run._specLinkId, changes, targetVehicleId);
        try {
            const link = await dataService.addSpecLink({ targetVehicleId, sourceRunId: run._realRunId });
            await dataService.updateSpecLink(link.id, changes, targetVehicleId);
            await softRefreshVehicles();
            if ('capacityFactor' in changes) await refreshComposites(targetVehicleId);
        } catch (error) {
            logIfUnauthorized('override_inherited_run', 'spec_link', null, error);
            showError('Error saving the inherited test: ' + error.message);
            throw error;
        }
    };

    const deleteSpecLink = async (linkId) => {
        const link = vehicles.flatMap(v => v.spec_links || []).find(l => l.id === linkId);
        try {
            await dataService.deleteSpecLink(linkId);
            await softRefreshVehicles();
            if (link && chargingSource(link.source_run_id)) await refreshComposites(link.target_vehicle_id);
        } catch (error) {
            logIfUnauthorized('delete_spec_link', 'spec_link', linkId, error);
            showError('Error removing spec link: ' + error.message);
        }
    };

    // ── RBAC helpers ──────────────────────────────────────────────────────────
    const isAdmin       = userRole === 'admin';
    const isContributor = userRole === 'admin' || userRole === 'contributor';
    const canCreate     = !!user; // any authenticated user can add vehicles/runs

    // Can this user edit a vehicle or run record?
    // resource: { user_id } for vehicles; for runs pass the parent vehicle
    // Mirrors can_write_vehicle (migration 099): a viewer owns their vehicle
    // only until a curator lists it.
    const ownsUnlisted = (resource) =>
        resource?.user_id === user.id && !isListedVehicle(resource);

    const canEdit = (resource) => {
        if (!user) return false;
        if (isContributor) return true;        // admin + contributor can edit anything
        return ownsUnlisted(resource);
    };

    // Can this user delete a record?
    const canDelete = (resource) => {
        if (!user) return false;
        if (isAdmin) return true;              // only admin can delete others' items
        return ownsUnlisted(resource);
    };

    // Can this user toggle public/private visibility?
    const canPublish = () => isContributor;

    // ── Voting actions ────────────────────────────────────────────────────────

    /** Load vouch count for a vehicle's specs (called when specs modal opens). */
    const loadSpecVouches = async (vehicleId) => {
        try {
            const data = await dataService.getVehicleSpecVouches(vehicleId);
            setSpecVouches(prev => ({ ...prev, [vehicleId]: data }));
        } catch (error) {
            showError('Error loading votes: ' + error.message);
        }
    };

    /** Toggle vouch on a vehicle's specs. Optimistic update. */
    const toggleSpecVouch = async (vehicleId) => {
        const current = specVouches[vehicleId] ?? { count: 0, myVouch: false };
        const optimistic = {
            count: current.myVouch ? current.count - 1 : current.count + 1,
            myVouch: !current.myVouch,
        };
        setSpecVouches(prev => ({ ...prev, [vehicleId]: optimistic }));
        try {
            const updated = await dataService.toggleSpecVouch(vehicleId);
            setSpecVouches(prev => ({ ...prev, [vehicleId]: updated }));
        } catch (error) {
            setSpecVouches(prev => ({ ...prev, [vehicleId]: current }));
            showError('Error saving vote: ' + error.message);
        }
    };

    /** Load run votes for an array of run IDs (called when a vehicle's runs are expanded). */
    const loadRunVotes = async (runIds) => {
        if (!runIds.length) return;
        try {
            const data = await dataService.getRunVotes(runIds);
            setRunVotes(prev => ({ ...prev, ...data }));
        } catch (error) {
            showError('Error loading run votes: ' + error.message);
        }
    };

    /** Toggle vouch/flag on a run. Optimistic update. */
    const toggleRunVote = async (runId, voteType) => {
        const current = runVotes[runId] ?? { vouch: 0, flag: 0, myVote: null };
        const removing = current.myVote === voteType;
        const optimistic = {
            vouch: current.vouch + (voteType === 'vouch' ? (removing ? -1 : (current.myVote === 'flag' ? 0 : 1)) : (current.myVote === 'vouch' ? -1 : 0)),
            flag:  current.flag  + (voteType === 'flag'  ? (removing ? -1 : (current.myVote === 'vouch' ? 0 : 1)) : (current.myVote === 'flag'  ? -1 : 0)),
            myVote: removing ? null : voteType,
        };
        setRunVotes(prev => ({ ...prev, [runId]: optimistic }));
        try {
            const updated = await dataService.toggleRunVote(runId, voteType);
            setRunVotes(prev => ({ ...prev, [runId]: updated }));
        } catch (error) {
            setRunVotes(prev => ({ ...prev, [runId]: current }));
            showError('Error saving vote: ' + error.message);
        }
    };

    /** Flag a spec field as inaccurate. Updates vehicles state optimistically. */
    const flagSpecField = async (vehicleId, fieldKey) => {
        setVehicles(prev => prev.map(v =>
            v.id === vehicleId
                ? { ...v, flagged_specs: v.flagged_specs?.includes(fieldKey) ? v.flagged_specs : [...(v.flagged_specs || []), fieldKey] }
                : v
        ));
        try {
            await dataService.flagSpecField(vehicleId, fieldKey);
        } catch (error) {
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, flagged_specs: (v.flagged_specs || []).filter(k => k !== fieldKey) }
                    : v
            ));
            showError('Error flagging field: ' + error.message);
        }
    };

    /**
     * Clear a spec flag. Admin only. The check here only saves a doomed round
     * trip: the RPC refuses anyone else itself (migration 069), and a refusal
     * lands in the catch below, which puts the flag back.
     */
    const unflagSpecField = async (vehicleId, fieldKey) => {
        if (!isAdmin) return;
        setVehicles(prev => prev.map(v =>
            v.id === vehicleId
                ? { ...v, flagged_specs: (v.flagged_specs || []).filter(k => k !== fieldKey) }
                : v
        ));
        try {
            await dataService.unflagSpecField(vehicleId, fieldKey);
        } catch (error) {
            setVehicles(prev => prev.map(v =>
                v.id === vehicleId
                    ? { ...v, flagged_specs: [...(v.flagged_specs || []), fieldKey] }
                    : v
            ));
            showError('Error removing flag: ' + error.message);
        }
    };

    // ── EPA test vehicle linking ────────────────────────────────────────────────

    /** Pass-through: server-side search used by the linking combobox. */
    const searchEpaTestVehicles = (query, year) => dataService.searchEpaTestVehicles(query, year);

    /** Pass-through: the test vehicles a variant's EPA suggestions are ranked from (#341). */
    const getEpaSuggestionCandidates = (query) => dataService.getEpaSuggestionCandidates(query);
    const getEpaDetail = (testVehicleIds) => dataService.getEpaDetail(testVehicleIds);

    const linkEpaTestVehicle = async (vehicleId, groupId, confidence, notes) => {
        try {
            await dataService.linkEpaTestVehicle(vehicleId, groupId, confidence, notes);
            // Re-fetch vehicles so epa_mappings reflects the new link immediately.
            const updated = await dataService.getVehicles();
            setVehicles(updated);
            showSuccess('EPA test vehicle linked.');
        } catch (error) {
            showError('Error linking EPA test vehicle: ' + error.message);
        }
    };

    /**
     * Create an EPA test vehicle from scratch (hand-entered, e.g. from a lab PDF)
     * and link it to the vehicle, then refresh so the curator form can fill in
     * coefficients, tests and phases.
     */
    const createAndLinkEpaTestVehicle = async (vehicleId, fields) => {
        try {
            await dataService.createEpaTestVehicle(fields);
            await dataService.linkEpaTestVehicle(vehicleId, fields.test_vehicle_id, 'likely', null);
            const updated = await dataService.getVehicles();
            setVehicles(updated);
            showSuccess('EPA test vehicle created and linked.');
        } catch (error) {
            showError('Error creating EPA test vehicle: ' + error.message);
            throw error;
        }
    };

    /** Which of these test_vehicle_ids already exist (for overwrite confirmation). */
    const getExistingEpaTestVehicleIds = (ids) => dataService.getExistingEpaTestVehicleIds(ids);
    /** Which certifications these test vehicles are already in, for the import review (#374). */
    const getEpaCertificationsFor = (ids) => dataService.getEpaCertificationsFor(ids);
    const getEpaTestVehicleIdentity = (testVehicles) => dataService.getEpaTestVehicleIdentity(testVehicles);

    // A vehicle's EPA Label (migration 095): its Guide rows, and the
    // configurations their Tested via links.
    const getVehicleGuideRows = (vehicleId) => dataService.getVehicleGuideRows(vehicleId);
    const getVehicleGuideCandidates = (vehicle) => dataService.getVehicleGuideCandidates(vehicle);
    const getGuideRowsTestedVia = (rows) => dataService.getGuideRowsTestedVia(rows);
    const planVehicleGuideLinks = () => dataService.planVehicleGuideLinks();

    const linkVehicleGuideRow = async (vehicleId, guideRow, via) => {
        try {
            const res = await dataService.linkVehicleGuideRow(vehicleId, guideRow, via);
            setVehicles(await dataService.getVehicles());
            showSuccess(res.linked.length
                ? `EPA Label linked, with ${res.linked.length} configuration${res.linked.length === 1 ? '' : 's'}.`
                : 'EPA Label linked.');
            return res;
        } catch (error) {
            showError('Error linking EPA Label: ' + error.message);
            throw error;
        }
    };

    const unlinkVehicleGuideRow = async (vehicleId, guideRowId, keepFor) => {
        try {
            await dataService.unlinkVehicleGuideRow(vehicleId, guideRowId, keepFor);
            setVehicles(await dataService.getVehicles());
            showSuccess('EPA Label unlinked.');
        } catch (error) {
            showError('Error unlinking EPA Label: ' + error.message);
            throw error;
        }
    };

    const applyVehicleGuideLinkPlan = async (entries) => {
        const result = await dataService.applyVehicleGuideLinkPlan(entries);
        setVehicles(await dataService.getVehicles());
        return result;
    };

    // Layer 4: test vehicles behind no EPA Label of their certification —
    // marked with the Guide link sweep's skip, never deleted.
    const planBehindNoLabel = () => dataService.planBehindNoLabel();
    const applyBehindNoLabel = async (plan) => {
        const result = await dataService.applyBehindNoLabel(plan);
        if (result.unlinked) setVehicles(await dataService.getVehicles());
        return result;
    };

    /**
     * Import parsed CSI-PDF test vehicles (clean-replace each), optionally linking one
     * to a vehicle, then refresh. Used by the PDF import modal from both Admin
     * and the per-vehicle curator section.
     */
    /**
     * Bulk-import a parsed EPA Fuel Economy Guide (#206).
     *
     * Staged rows only — nothing is written to epa_test_vehicles here. Promotion
     * onto a test vehicle is a separate, curator-driven step, because no key joins the
     * two automatically.
     */
    const importFeGuide = async (rows, sourceFile = null) => {
        try {
            const res = await dataService.importFeGuideRows(rows, sourceFile);
            const parts = [];
            if (res.imported) parts.push(`${res.imported} new`);
            if (res.updated)  parts.push(`${res.updated} updated`);
            if (res.failed)   parts.push(`${res.failed} failed`);
            showSuccess(`Fuel Economy Guide: ${parts.join(', ') || 'nothing to import'}.`);
            return res;
        } catch (error) {
            showError('Guide import failed: ' + error.message);
            throw error;
        }
    };

    const getFeGuideSummary = () => dataService.getFeGuideSummary();

    const getFeGuideCandidates = (testVehicle) => dataService.getFeGuideCandidates(testVehicle);

    /**
     * Attach a guide row to a test vehicle and copy its figures across (#206).
     *
     * Reports what was skipped as well as what landed: a field the curator has
     * overridden by hand is deliberately left alone, and a silent skip reads as
     * a bug rather than as the rule working.
     */
    /**
     * Link a Guide row to a test vehicle in one certification (#374).
     * `linkRowId` names the certification; without it the link goes to the
     * one the Guide row's own year and Test Group name.
     */
    const linkFeGuideRow = async (testVehicleId, feRowId, opts = {}) => {
        try {
            const res = await dataService.linkFeGuideRow(testVehicleId, feRowId, opts);
            // The Guide's figures reach the UI through the vehicle's
            // epa_vehicle_mappings — so without this the card keeps rendering
            // the pre-link values and the curator cannot see whether the row
            // they picked was the right one until they reload. Same reason
            // every sibling EPA mutation here refreshes.
            await softRefreshVehicles();
            const note = res.held.length
                ? `${res.applied.length} field(s) read from the guide, ${res.held.length} left as curator-set.`
                : `${res.applied.length} field(s) read from the guide.`;
            showSuccess(note);
            return res;
        } catch (error) {
            showError('Could not link the guide row: ' + error.message);
            throw error;
        }
    };

    /**
     * Link many test vehicles, then refresh ONCE (#238).
     *
     * The single-link wrapper above refreshes every vehicle after each call,
     * which is right for one link and ruinous for a batch — ninety-eight links
     * meant ninety-eight runs of the app's largest query, so the sweep appeared
     * to hang and only the last toast survived. One refresh at the end reaches
     * the same state.
     */
    const linkFeGuideRows = async (pairs) => {
        try {
            const res = await dataService.linkFeGuideRows(pairs);
            if (res.linked > 0) await softRefreshVehicles();
            if (res.failures.length) {
                showError(`${res.linked} linked, ${res.failures.length} failed — `
                    + res.failures.slice(0, 3).map(f => f.testVehicleId).join(', '));
            }
            return res;
        } catch (error) {
            showError('Could not link the guide rows: ' + error.message);
            throw error;
        }
    };

    const getFeGuideRow = (id) => dataService.getFeGuideRow(id);
    const getTestVehiclesForCertStats = () => dataService.getTestVehiclesForCertStats();
    const getTestVehiclesForCurves = () => dataService.getTestVehiclesForCurves();
    // The linking sweep (#238), Guide row first (utils/guideRowSweep.js).
    const getGuideRowSweep = () => dataService.getGuideRowSweep();
    const getFeLinkProgress = () => dataService.getFeLinkProgress();
    const setFeLinkSkipped = (id, skipped, note, opts) => dataService.setFeLinkSkipped(id, skipped, note, opts);
    // Data Checks skips (#321, migration 066).
    const getDataCheckSkips = () => dataService.getDataCheckSkips();
    const setDataCheckSkip = (vehicleId, checkKey, fingerprint, note) =>
        dataService.setDataCheckSkip(vehicleId, checkKey, fingerprint, note);
    const recordDataCheckSkips = (skips) => dataService.recordDataCheckSkips(skips);
    // The public browser (#235). Both are read-once-per-mount loads over small
    // result sets, so they are plain pass-throughs with no caching layer here.
    const getFeGuideRows = () => dataService.getFeGuideRows();
    const getFeGuideVehicleLinks = () => dataService.getFeGuideVehicleLinks();

    /** Take the published value for fields the curator had been holding. */
    const acceptFeGuideValues = async (testVehicleId, columns) => {
        try {
            const res = await dataService.acceptFeGuideValues(testVehicleId, columns);
            await softRefreshVehicles();
            showSuccess(`${res.accepted.length} field(s) now use the published value.`);
            return res;
        } catch (error) {
            showError('Could not apply the guide value: ' + error.message);
            throw error;
        }
    };

    const unlinkFeGuideRow = async (testVehicleId, opts = {}) => {
        try {
            const res = await dataService.unlinkFeGuideRow(testVehicleId, opts);
            await softRefreshVehicles();
            showSuccess('Unlinked.');
            return res;
        } catch (error) {
            showError('Could not unlink: ' + error.message);
            throw error;
        }
    };

    const importEpaCsiTestVehicles = async (testVehicles, { certifications = [], linkVehicleId, linkTestVehicleIds = [], onProgress } = {}) => {
        try {
            let keptCount = 0;
            let guardedCount = 0;
            let sparedCount = 0;
            for (const [i, g] of testVehicles.entries()) {
                onProgress?.({ done: i, total: testVehicles.length, name: g.test_vehicle_id });
                const res = await dataService.importEpaTestVehicleFull(g);
                keptCount += res?.kept?.length ?? 0;
                if (res?.guarded?.length) guardedCount += 1;
                sparedCount += res?.spared ?? 0;
            }
            // One certification per file, after the test vehicles it names
            // exist (#374). Before migration 082 this is a no-op.
            let certAdded = 0;
            let recertified = 0;
            for (const { certification, members } of certifications) {
                const res = await dataService.importEpaCertification(certification, members);
                if (res?.action === 'insert') certAdded += 1;
                if (res?.recertified) recertified += 1;
            }
            onProgress?.({ done: testVehicles.length, total: testVehicles.length, name: null });
            if (linkVehicleId) {
                for (const tgid of linkTestVehicleIds) {
                    try { await dataService.linkEpaTestVehicle(linkVehicleId, tgid, 'verified', null); }
                    catch { /* already linked — ignore UNIQUE conflict */ }
                }
            }
            const updated = await dataService.getVehicles();
            setVehicles(updated);
            showSuccess(`Imported ${testVehicles.length} EPA config(s) from PDF.`
                + (keptCount ? ` Kept ${keptCount} hand-edited value(s) that differ from the PDF.` : '')
                + (guardedCount ? ` ${guardedCount} config(s) already held a newer model year's certification, so its year, Test Group, covered models and every value it already had were kept; the older file only filled blanks.` : '')
                + (sparedCount ? ` Kept ${sparedCount} stored test(s), phase(s) or coefficient set(s) this file does not list: an import never removes them, as another certification's file may list them.` : '')
                + (certAdded ? ` ${certAdded} new certification(s).` : '')
                + (recertified ? ` ${recertified} recertified.` : ''));
            return { count: testVehicles.length, kept: keptCount, guarded: guardedCount, spared: sparedCount, certifications: certAdded, recertified };
        } catch (error) {
            showError('PDF import failed: ' + error.message);
            throw error;
        }
    };

    const updateEpaMapping = async (mappingId, updates) => {
        try {
            await dataService.updateEpaMapping(mappingId, updates);
            const updated = await dataService.getVehicles();
            setVehicles(updated);
        } catch (error) {
            showError('Error updating EPA mapping: ' + error.message);
        }
    };

    /**
     * Make a link the vehicle's primary EPA configuration (#322).
     *
     * Applied at once and written behind it, like a Data Checks skip: every
     * figure on the vehicle follows the choice, and waiting on a full
     * getVehicles() before the radio moved would read as a missed click. A
     * failed write puts the previous primary back.
     */
    const setPrimaryEpaMapping = async (vehicleId, mappingId) => {
        const previous = vehicles.find(v => v.id === vehicleId)?.epa_mappings?.find(m => m.isPrimary)?.id ?? null;
        const mark = (pickId) => setVehicles(prev => prev.map(v => v.id !== vehicleId ? v : {
            ...v,
            epa_mappings: (v.epa_mappings ?? []).map(m => ({ ...m, isPrimary: m.id === pickId })),
        }));
        mark(mappingId);
        try {
            await dataService.setPrimaryEpaMapping(mappingId);
        } catch (error) {
            mark(previous);
            showError('Primary configuration not saved, so it has been put back: ' + error.message);
        }
    };

    const unlinkEpaTestVehicle = async (mappingId) => {
        try {
            await dataService.unlinkEpaTestVehicle(mappingId);
            const updated = await dataService.getVehicles();
            setVehicles(updated);
            showSuccess('EPA test vehicle unlinked.');
        } catch (error) {
            showError('Error unlinking EPA test vehicle: ' + error.message);
        }
    };

    /** Pass-through: fetch all test vehicles with linked vehicles for admin panel. */
    const getEpaTestVehiclesAdmin = () => dataService.getEpaTestVehiclesAdmin();

    /** Every test vehicle with what the reconciliation checks read (#229). Read-only. */
    const getEpaTestVehiclesForAudit = () => dataService.getEpaTestVehiclesForAudit();

    /**
     * Update editable fields on an EPA test vehicle.
     * Accepts any subset of: { label_method, display_name }.
     * Soft-refreshes vehicles so chart labels and vehicle cards reflect the change.
     */
    const updateEpaTestVehicle = async (testVehicleId, updates) => {
        await dataService.updateEpaTestVehicle(testVehicleId, updates);
        softRefreshVehicles();
    };

    /** Convenience alias: update only label_method. */
    const updateEpaLabelMethod = async (testVehicleId, method) => {
        await dataService.updateEpaLabelMethod(testVehicleId, method);
    };

    // ── EPA curator hierarchy (coefficient sets, tests, phases, audit) ──────────
    // Used by the curator form in Tests & Data. Save helpers return the saved row
    // so the form can update local state; the form re-fetches the full hierarchy
    // via getEpaTestVehicleFull as needed.

    /** Pass-through: fetch a test vehicle with its coefficient sets, tests and phases. */
    const getEpaTestVehicleFull = (testVehicleId, opts) => dataService.getEpaTestVehicleFull(testVehicleId, opts);

    const saveEpaCoefficientSet = async (row) => {
        try {
            const saved = await dataService.saveEpaCoefficientSet(row);
            softRefreshVehicles(); // primary coeffs feed the curve
            return saved;
        } catch (error) {
            showError('Error saving coefficient set: ' + error.message);
            throw error;
        }
    };

    const deleteEpaCoefficientSet = async (id) => {
        try {
            await dataService.deleteEpaCoefficientSet(id);
            softRefreshVehicles();
        } catch (error) {
            showError('Error deleting coefficient set: ' + error.message);
            throw error;
        }
    };

    const saveEpaTest = async (row) => {
        try {
            const saved = await dataService.saveEpaTest(row);
            softRefreshVehicles(); // tests feed η / charger-eff derivations
            return saved;
        } catch (error) {
            showError('Error saving test: ' + error.message);
            throw error;
        }
    };

    const deleteEpaTest = async (id) => {
        try {
            await dataService.deleteEpaTest(id);
            softRefreshVehicles();
        } catch (error) {
            showError('Error deleting test: ' + error.message);
            throw error;
        }
    };

    const saveEpaPhase = async (row) => {
        try {
            const saved = await dataService.saveEpaPhase(row);
            softRefreshVehicles(); // HWY-phase consumption drives η
            return saved;
        } catch (error) {
            showError('Error saving phase: ' + error.message);
            throw error;
        }
    };

    const deleteEpaPhase = async (id) => {
        try {
            await dataService.deleteEpaPhase(id);
            softRefreshVehicles();
        } catch (error) {
            showError('Error deleting phase: ' + error.message);
            throw error;
        }
    };

    /** Append an audit-trail entry. Best-effort: failures must never block or
     *  surface from the edit that triggered them (fire-and-forget). */
    const logEpaFieldEdit = (entry) =>
        Promise.resolve(dataService.logEpaFieldEdit(entry)).catch(() => {});

    /** Pass-through: read the audit trail for a row. */
    const getEpaFieldAudit = (tableName, rowId) => dataService.getEpaFieldAudit(tableName, rowId);

    /** Pass-through: read the audit trail for a whole test vehicle (+ its child rows). */
    const getEpaAuditForTestVehicle = (testVehicleId) =>
        dataService.getEpaAuditForTestVehicle(testVehicleId);

    // ── Performance testing (acceleration / braking) ────────────────────────

    /** Sessions (with runs and splits) for one vehicle. Read-only, no refresh. */
    const getPerformanceSessions = (vehicleId) => dataService.getPerformanceSessions(vehicleId);

    /** Reported summaries with their speed-window intervals, for one vehicle. */
    const getPerformanceSummaries = (vehicleId) => dataService.getPerformanceSummaries(vehicleId);

    /**
     * Import a parsed performance CSV as one session with its runs and splits.
     * `parsed` is the output of parsePerformanceCSV().
     */
    const importPerformanceSession = async (vehicleId, parsed, meta) => {
        try {
            const session = await dataService.importPerformanceSession(vehicleId, parsed, meta);
            showSuccess(`Imported ${parsed.runs.length} run${parsed.runs.length === 1 ? '' : 's'}.`);
            return session;
        } catch (error) {
            showError('Import failed: ' + error.message);
            throw error;
        }
    };

    /** Which existing runs, if any, a parsed export already describes. */
    const findMatchingPerformanceRuns = (vehicleId, parsedRuns) =>
        dataService.findMatchingPerformanceRuns(vehicleId, parsedRuns);

    /** Layer a second export's splits onto runs that already exist. */
    const mergePerformanceSplits = async (match, parsedRuns) => {
        try {
            const res = await dataService.mergePerformanceSplits(match, parsedRuns);
            if (res.pointsAdded > 0) {
                showSuccess(`Added ${res.pointsAdded} splits across ${res.runsUpdated} existing runs.`);
            } else {
                // A no-op is NOT a success. Say which step produced nothing, so
                // "it said it worked but nothing appeared" can't happen again.
                const why =
                    res.runsMatched === 0   ? 'none of the runs in this file matched by timestamp'
                  : res.splitsSeen === 0    ? 'no splits were found in the file — the format may not be recognized'
                  : res.alreadyPresent > 0  ? 'every split in this file is already on these runs'
                  : 'the file produced no new splits';
                showError(`Nothing was added: ${why}.`);
            }
            return res;
        } catch (error) {
            showError('Merge failed: ' + error.message);
            throw error;
        }
    };

    /** Edit a session's own fields — its attribution, chiefly. */
    const savePerformanceSession = async (row) => {
        try {
            return await dataService.savePerformanceSession(row);
        } catch (error) {
            showError('Save failed: ' + error.message);
            throw error;
        }
    };

    const deletePerformanceSession = async (id) => {
        try {
            await dataService.deletePerformanceSession(id);
            showSuccess('Testing session deleted.');
        } catch (error) {
            showError('Delete failed: ' + error.message);
            throw error;
        }
    };

    /**
     * Save a reported result. Refreshes vehicles because summaries ride along on
     * the vehicle record and feed the comparison charts.
     */
    // These do NOT refresh the vehicles list. Summaries aren't embedded in
    // getVehicles (see the note there), so refetching every vehicle on each
    // field blur would cost a full reload and change nothing on screen — the
    // performance section owns and reloads its own data.
    const savePerformanceSummary = async (row) => {
        try {
            return await dataService.savePerformanceSummary(row);
        } catch (error) {
            showError('Save failed: ' + error.message);
            throw error;
        }
    };

    /** Create a published result and its speed windows from a parsed paste. */
    // ── Sources (#327) ────────────────────────────────────────────────────────

    const getSources = () => dataService.getSources();

    const saveSource = async (row) => {
        try {
            return await dataService.saveSource(row);
        } catch (error) {
            // 23505: the unique index on lower(name).
            showError('Source not saved: ' + (error.code === '23505' ? 'a source with that name already exists.' : error.message));
            throw error;
        }
    };

    const deleteSource = async (id) => {
        try {
            await dataService.deleteSource(id);
            showSuccess('Source deleted. Its results keep the name as text.');
        } catch (error) {
            showError('Source not deleted: ' + error.message);
            throw error;
        }
    };

    /**
     * The id to write for a picked source, creating it first when it is new.
     * `picked` is what utils/sources.pickedSource returns.
     */
    const ensureSourceId = async ({ source = null, newName = null } = {}) => {
        if (source?.id != null) return source.id;
        if (!newName) return null;
        const saved = await saveSource({ name: newName });
        return saved?.id ?? null;
    };

    /**
     * Write a planned batch of published results (#327), and report once.
     *
     * One row at a time, and a failure does not stop the rest: each result is
     * written atomically with its speed windows, so a partial batch is a set of
     * whole results plus a list of the lines that were not imported.
     *
     * @param {Array<{ line, updateId: number|null, write: { fields, intervals } }>} writes
     * @returns {{ created: number, updated: number, failures: Array<{ line, message }> }}
     */
    const importPublishedResults = async (writes) => {
        let created = 0;
        let updated = 0;
        const failures = [];
        for (const w of writes) {
            try {
                if (w.updateId != null) {
                    await dataService.replacePublishedResult(w.updateId, w.write);
                    updated++;
                } else {
                    await dataService.importPublishedResult(w.write);
                    created++;
                }
            } catch (error) {
                failures.push({ line: w.line, message: error.message });
            }
        }
        if (failures.length) showError(`${failures.length} of ${writes.length} results were not imported.`);
        else showSuccess(`Imported ${created + updated} result${created + updated === 1 ? '' : 's'}.`);
        return { created, updated, failures };
    };

    const importPublishedResult = async (parsed) => {
        try {
            const saved = await dataService.importPublishedResult(parsed);
            const n = parsed.intervals?.length ?? 0;
            showSuccess(`Result imported${n ? ` with ${n} speed window${n === 1 ? '' : 's'}` : ''}.`);
            return saved;
        } catch (error) {
            showError('Import failed: ' + error.message);
            throw error;
        }
    };

    const deletePerformanceSummary = async (id) => {
        try {
            await dataService.deletePerformanceSummary(id);
            showSuccess('Result deleted.');
        } catch (error) {
            showError('Delete failed: ' + error.message);
            throw error;
        }
    };

    const savePerformanceInterval = async (row) => {
        try {
            return await dataService.savePerformanceInterval(row);
        } catch (error) {
            showError('Save failed: ' + error.message);
            throw error;
        }
    };

    const deletePerformanceInterval = async (id) => {
        try {
            await dataService.deletePerformanceInterval(id);
        } catch (error) {
            showError('Delete failed: ' + error.message);
            throw error;
        }
    };

    /** Delete an EPA test vehicle and its vehicle mappings, then refresh vehicles. */
    const deleteEpaTestVehicle = async (testVehicleId) => {
        try {
            await dataService.deleteEpaTestVehicle(testVehicleId);
            const updated = await dataService.getVehicles();
            setVehicles(updated);
            showSuccess('EPA test vehicle deleted.');
        } catch (error) {
            showError('Delete failed: ' + error.message);
            throw error;
        }
    };

    /**
     * Bulk-import EPA test vehicles from the parsed testcar sheet, then create
     * vehicle mappings for any test vehicles the user linked to a vehicle.
     *
     * @param {Array<Object>} testVehicles  Rows for epa_test_vehicles upsert
     * @param {Array<{vehicleId, testVehicleId}>} mappings  Vehicle → test vehicle links to create
     */
    const importEpaTestVehicles = async (testVehicles, mappings) => {
        try {
            await dataService.bulkUpsertEpaTestVehicles(testVehicles);
            // Create mappings sequentially; skip if already linked (upsert would conflict)
            for (const { vehicleId, testVehicleId } of mappings) {
                try {
                    await dataService.linkEpaTestVehicle(vehicleId, testVehicleId, 'likely', null);
                } catch {
                    // Ignore duplicate-link errors (UNIQUE constraint) — mapping already exists
                }
            }
            const updated = await dataService.getVehicles();
            setVehicles(updated);
            showSuccess(`Imported ${testVehicles.length} EPA test vehicle(s), linked ${mappings.length}.`);
            return { testVehiclesCount: testVehicles.length, mappingsCount: mappings.length };
        } catch (error) {
            showError('EPA import failed: ' + error.message);
            throw error;
        }
    };

    // ── Admin actions ─────────────────────────────────────────────────────────
    const getUsersForAdmin = async () => {
        // Let the error propagate to AdminView so it can show it inline.
        // showError would only flash the global banner and return [], hiding the cause.
        return await dataService.getUsersForAdmin();
    };

    const setUserRoleAction = async (targetUserId, newRole) => {
        try {
            await dataService.setUserRole(targetUserId, newRole);
        } catch (error) {
            showError('Error updating role: ' + error.message);
            throw error;
        }
    };

    // Optimistic: the box flips at once and flips back if the write fails.
    const setEmailOptIn = async (value) => {
        const previous = emailOptIn;
        setEmailOptInState(value);
        try {
            setEmailOptInState(await dataService.setEmailOptIn(value));
        } catch (error) {
            setEmailOptInState(previous);
            showError('Could not save your email choice: ' + error.message);
        }
    };

    const signOut = async () => {
        await dataService.signOut();
        window.location.reload();
    };

    // Admins/contributors can hide a run's test data (disputed, incomplete) without
    // deleting it. Everyone else — including anonymous viewers — never sees it, in
    // Tests & Data or in any chart/compare tab, since all of those read from `vehicles`.
    //
    // Capacity and EPA range are attached here too (#323, #324): resolved from
    // specs, the primary EPA configuration and inheritance, on every change to
    // any of them — including the optimistic ones that never refetch, like
    // choosing a primary. Resolved in getVehicles() they went stale until reload.
    //
    // Color, photo and tags come down the inheritance chain here for the same
    // reason (vehicleInheritance.js): a variant points at its source rather than
    // holding copies, so a replaced photo reaches it on the next render. The
    // resolved values take the usual keys; editors read `own`.
    //
    // Each vehicle's platform rows go on as `platforms` before the figures are
    // worked out, because a platform is the last fallback for a vehicle's specs
    // (#352) and the figures read specs.
    //
    // Unlisted tests (#394) never reach a viewer's `runs` — but the ones that
    // still count travel beside them as `pooledRuns`, so the statistics a
    // viewer sees (composites, spreads, best windows) are the ones a
    // contributor sees. utils/runListing.statisticalRuns is how they are read.
    //
    // Unlisted vehicles (vehicleListing.js) are resolved with the rest, so a
    // listed variant inherits from an unlisted source as it would from any,
    // and then left out of `vehicles` for everyone but curators and their
    // creator. `fleet` keeps them, for what must see the whole lineage:
    // stacks and the Lineage view, which name one only as "Unlisted record".
    const fleet = useMemo(() => {
        const sessionOf = r => sessionFor(testSessions, r);
        const shown = vehicles.map(v => ({
            ...v,
            runs: isContributor ? v.runs : (v.runs || []).filter(isListed),
            pooledRuns: poolOf(v.runs, sessionOf),
        }));
        return withVehicleFigures(withPlatforms(withInheritance(shown, manufacturers), platformsById));
    }, [vehicles, isContributor, platformsById, testSessions, manufacturers]);
    const visibleVehicles = useMemo(
        () => fleet.filter(v => listedFor(v, { isContributor, userId: user?.id })),
        [fleet, isContributor, user?.id],
    );
    useEffect(() => { visibleVehiclesRef.current = visibleVehicles; }, [visibleVehicles]);

    const value = {
        vehicles: visibleVehicles,
        fleet,
        selectedVehicles,
        user,
        userRole,
        emailOptIn,
        setEmailOptIn,
        isAdmin,
        isContributor,
        canCreate,
        canEdit,
        canDelete,
        canPublish,
        loading,
        headerImageUrl,
        appNotification,
        clearNotification,
        showUndoable,
        showSuccess,
        showError,
        uploadHeaderImage,
        publishModelConstant,
        clearPublishedConstants,
        toggleVehicleSelection,
        removeVehicleSelection,
        clearAllSelections,
        setVehicleSelection,
        addVehicle,
        importVehicles,
        updateVehicle,
        reorderVehicles,
        duplicateVehicle,
        createVariant,
        deleteVehicle,
        copyRunToVehicle,
        moveRunToVehicle,
        duplicateRun,
        addRun,
        updateRun,
        setDefaultRun,
        setPairedChargingRun,
        deleteRun,
        tags,
        createTag,
        syncVehicleTags,
        uploadVehicleImage,
        saveSizePhoto,
        copySizePhoto,
        deleteSizePhoto,
        backfillVehicleThumbnails,
        backfillChargeSummaries,
        rebuildAllComposites,
        refreshComposites,
        toggleVehicleVisibility,
        replaceRunData,
        mergeRunData,
        exportData,
        importData,
        importTableauSessions,
        updateVehicleSpecs,
        overrideInheritedRun,
        specCustomFieldSuggestions,
        specVouches,
        runVotes,
        loadSpecVouches,
        toggleSpecVouch,
        loadRunVotes,
        toggleRunVote,
        flagSpecField,
        unflagSpecField,
        getUsersForAdmin,
        setUserRole: setUserRoleAction,
        signOut,
        initializeApp,
        units,
        toggleUnits,
        manufacturers,
        platforms,
        platformsAvailable,
        // Migration 086 applied: the battery revision and capacity factor can
        // be written. Read from the service, which learns it from getVehicles.
        batteryRevisionAvailable: dataService.batteryRevisionAvailable,
        platformsById,
        savePlatform,
        deletePlatform,
        chartHelp,
        updateChartHelp,
        addManufacturer,
        updateManufacturer,
        deleteManufacturer,
        addSpecLink,
        updateSpecLink,
        deleteSpecLink,
        clearDefaultRun,
        testSessions,
        createTestSession,
        updateTestSession,
        deleteTestSession,
        setRunsSession,
        searchEpaTestVehicles,
        getEpaSuggestionCandidates,
        getEpaDetail,
        linkEpaTestVehicle,
        createAndLinkEpaTestVehicle,
        importEpaCsiTestVehicles,
        importFeGuide,
        getFeGuideSummary,
        getFeGuideCandidates,
        linkFeGuideRow,
        unlinkFeGuideRow,
        getFeGuideRow,
        getFeGuideRows,
        getFeGuideVehicleLinks,
        getTestVehiclesForCertStats,
        getTestVehiclesForCurves,
        linkFeGuideRows,
        getGuideRowSweep,
        getFeLinkProgress,
        setFeLinkSkipped,
        getDataCheckSkips,
        setDataCheckSkip,
        recordDataCheckSkips,
        getBrandAliases,
        getBrandDivisionSummary,
        getBrandUsageSummary,
        addBrandAlias,
        deleteBrandAlias,
        mergeManufacturers,
        updateTag,
        deleteTag,
        mergeTags,
        acceptFeGuideValues,
        getExistingEpaTestVehicleIds,
        getEpaCertificationsFor,
        getEpaTestVehicleIdentity,
        getVehicleGuideRows,
        getVehicleGuideCandidates,
        getGuideRowsTestedVia,
        planVehicleGuideLinks,
        linkVehicleGuideRow,
        unlinkVehicleGuideRow,
        applyVehicleGuideLinkPlan,
        planBehindNoLabel,
        applyBehindNoLabel,
        updateEpaMapping,
        setPrimaryEpaMapping,
        unlinkEpaTestVehicle,
        importEpaTestVehicles,
        getEpaTestVehiclesAdmin,
        getEpaTestVehiclesForAudit,
        deleteEpaTestVehicle,
        updateEpaLabelMethod,
        updateEpaTestVehicle,
        // Performance testing (acceleration / braking)
        performanceCounts,
        getPerformanceSessions,
        getPerformanceSummaries,
        importPerformanceSession,
        findMatchingPerformanceRuns,
        mergePerformanceSplits,
        savePerformanceSession,
        deletePerformanceSession,
        savePerformanceSummary,
        importPublishedResult,
        importPublishedResults,
        getSources,
        saveSource,
        deleteSource,
        ensureSourceId,
        deletePerformanceSummary,
        savePerformanceInterval,
        deletePerformanceInterval,
        // EPA curator hierarchy
        getEpaTestVehicleFull,
        saveEpaCoefficientSet,
        deleteEpaCoefficientSet,
        saveEpaTest,
        deleteEpaTest,
        saveEpaPhase,
        deleteEpaPhase,
        logEpaFieldEdit,
        getEpaFieldAudit,
        getEpaAuditForTestVehicle,
    };

    return (
        <AppContext.Provider value={value}>
            {children}
        </AppContext.Provider>
    );
}

export function useAppContext() {
    const context = useContext(AppContext);
    if (!context) {
        throw new Error('useAppContext must be used within an AppProvider');
    }
    return context;
}
