/*
 * Shared frontend state.
 *
 * The application currently uses classic scripts and inline HTML handlers. Keeping
 * this state in one early-loaded file lets the feature files share it without
 * introducing a bundler or changing the existing browser entry point.
 * Holds non-secret driver/route display state and transient scanner/view state.
 * The saved driver object is not authentication; the backend session cookie is.
 */

// Restores the driver's display data from localStorage, not a session credential.
let currentDriver = JSON.parse(localStorage.getItem('currentDriver')) || null;

// Restores the selected route from localStorage.
let activeRoute = JSON.parse(localStorage.getItem('activeRoute')) || null;

// Stores the stop currently associated with the camera upload control.
let currentStopId = null;

// Stores the stops loaded for the active route.
let currentStops = [];

// Stores packages loaded for the route-wide pick list.
let currentPicklistPackages = [];

// Stores the package awaiting a damage-photo upload.
let pendingPicklistDamagePackage = null;

// Tracks deliveries whose required packages have been scanned in this session.
let scannedDeliveries = {};

// Mirrors offline package checks loaded from IndexedDB for the active view.
let offlinePackageChecks = {};

// Holds the active barcode camera stream, when one is running.
let packageScannerStream = null;

// Holds the animation frame used by the native BarcodeDetector loop.
let packageScannerFrameId = null;

// Prevents multiple barcode results from being submitted at once.
let packageScannerBusy = false;

// Holds the ZXing reader used by browsers that need the camera fallback.
let packageCodeReader = null;