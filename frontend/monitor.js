/*
 * Internal operations monitor behavior.
 *
 * The token stays in sessionStorage for this browser tab only and is sent in a
 * request header. The dashboard polls the protected endpoint every ten seconds.
 */

const monitorTokenInput = document.getElementById('monitorToken');
const connectButton = document.getElementById('connectButton');
const accessMessage = document.getElementById('accessMessage');
const metricsPanel = document.getElementById('metricsPanel');
const monitorState = document.getElementById('monitorState');
const updatedAt = document.getElementById('updatedAt');
let monitorToken = sessionStorage.getItem('monitorToken') || '';
let monitorTimer = null;

// Updates the connection state shown in the page header.
function setMonitorState(label, stateClass) {
    monitorState.textContent = label;
    monitorState.className = `state ${stateClass}`;
}

// Formats a metric percentage for compact display.
function formatPercent(value) {
    return `${Number(value || 0)}%`;
}

// Renders the latest metrics response into the dashboard cards.
function renderMetrics(metrics) {
    document.getElementById('cpuValue').textContent = formatPercent(metrics.cpu.used_percent);
    document.getElementById('cpuDetail').textContent = `${metrics.cpu.cores} cores, load ${metrics.cpu.load_1m}`;
    document.getElementById('memoryValue').textContent = formatPercent(metrics.memory.used_percent);
    document.getElementById('memoryDetail').textContent = `${metrics.memory.used_mb} / ${metrics.memory.total_mb} MB`;
    document.getElementById('diskValue').textContent = `${metrics.disk.used_percent}% brugt`;
    document.getElementById('diskDetail').textContent = `${metrics.disk.free_mb} MB fri (${metrics.disk.path})`;
    document.getElementById('databaseValue').textContent = `${metrics.database.size_mb} MB`;
    document.getElementById('databaseDetail').textContent = `${metrics.database.active_connections} aktive forbindelser`;
    updatedAt.textContent = `Senest opdateret: ${new Date(metrics.collected_at).toLocaleTimeString(I18n.locale)}`;
}

// Stops polling after authentication fails or the backend becomes unavailable.
function stopMonitorPolling() {
    if (monitorTimer !== null) {
        window.clearInterval(monitorTimer);
        monitorTimer = null;
    }
}

// Requests and renders current system metrics.
async function loadMetrics() {
    if (!monitorToken) return;

    try {
        const response = await fetch('/api/monitor/metrics', {
            headers: { 'X-Monitor-Token': monitorToken },
            cache: 'no-store'
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Monitor kunne ikke hentes');
        }

        renderMetrics(data);
        metricsPanel.classList.remove('hidden');
        accessMessage.textContent = '';
        setMonitorState('Forbundet', 'state-good');
    } catch (error) {
        console.error('Monitor-fejl:', error);
        metricsPanel.classList.add('hidden');
        setMonitorState('Ikke forbundet', 'state-error');
        accessMessage.textContent = error.message;
        stopMonitorPolling();
    }
}

// Starts metric polling with the supplied monitor token.
function connectMonitor() {
    monitorToken = monitorTokenInput.value.trim();
    if (!monitorToken) {
        accessMessage.textContent = 'Indtast monitor-token';
        return;
    }

    sessionStorage.setItem('monitorToken', monitorToken);
    stopMonitorPolling();
    loadMetrics();
    monitorTimer = window.setInterval(loadMetrics, 10000);
}

// Wires the connect button and token Enter key to the monitor connection flow.
connectButton.addEventListener('click', connectMonitor);
monitorTokenInput.addEventListener('keydown', function(event) {
    if (event.key === 'Enter') connectMonitor();
});

if (monitorToken) {
    monitorTokenInput.value = monitorToken;
    connectMonitor();
}