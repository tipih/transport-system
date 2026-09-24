#!/usr/bin/env node
/*
 * Low-impact ramp load test.
 *
 * Sends GET requests only and increases the request rate in fixed stages. The
 * default target is the read-only health endpoint, so the script cannot create,
 * update, or delete transport data unless the caller deliberately supplies a
 * different read-only URL.
 *
 * Example:
 *   node scripts/ramp-load-test.js --url http://localhost:3000/api/health
 */

const DEFAULTS = {
    url: 'http://localhost:3000/api/health',
    startRps: 1,
    stepRps: 1,
    stageSeconds: 30,
    maxRps: 10,
    durationSeconds: 180,
    timeoutMs: 5000
};

// Reads simple --name value command-line options.
function readOptions(argv) {
    const options = {...DEFAULTS};

    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (!argument.startsWith('--')) continue;

        const name = argument.slice(2);
        if (name === 'help') {
            printHelp();
            process.exit(0);
        }

        const value = argv[index + 1];
        if (!value || value.startsWith('--')) {
            throw new Error(`Missing value for --${name}`);
        }

        const numberOptions = {
            'start-rps': 'startRps',
            'step-rps': 'stepRps',
            'stage-seconds': 'stageSeconds',
            'max-rps': 'maxRps',
            duration: 'durationSeconds',
            timeout: 'timeoutMs'
        };

        if (name === 'url') {
            options.url = value;
        } else if (numberOptions[name]) {
            options[numberOptions[name]] = Number(value);
        } else {
            throw new Error(`Unknown option --${name}`);
        }

        index += 1;
    }

    validateOptions(options);
    return options;
}

// Rejects unsafe or nonsensical test settings before requests begin.
function validateOptions(options) {
    const positiveOptions = [
        'startRps',
        'stepRps',
        'stageSeconds',
        'maxRps',
        'durationSeconds',
        'timeoutMs'
    ];

    positiveOptions.forEach(name => {
        if (!Number.isFinite(options[name]) || options[name] <= 0) {
            throw new Error(`--${name} must be greater than zero`);
        }
    });

    if (options.startRps > options.maxRps) {
        throw new Error('--start-rps cannot be greater than --max-rps');
    }
}

// Prints the conservative command-line interface for the test runner.
function printHelp() {
    console.log(`
Ramp load test options:

  --url URL             Read-only GET target (default: ${DEFAULTS.url})
  --start-rps NUMBER    Initial requests per second (default: ${DEFAULTS.startRps})
  --step-rps NUMBER     Increase per stage (default: ${DEFAULTS.stepRps})
  --stage-seconds NUM   Length of each stage (default: ${DEFAULTS.stageSeconds})
  --max-rps NUMBER      Maximum requests per second (default: ${DEFAULTS.maxRps})
  --duration NUMBER     Total test duration in seconds (default: ${DEFAULTS.durationSeconds})
  --timeout NUMBER      Request timeout in milliseconds (default: ${DEFAULTS.timeoutMs})
  --help                Show this help
`);
}

// Tracks response timing and status outcomes for one ramp stage.
function createStageStats(rps) {
    return {
        rps,
        started: 0,
        completed: 0,
        errors: 0,
        durations: []
    };
}

// Sends one timed GET request and records its result in the current stage.
async function sendRequest(url, timeoutMs, stats) {
    const startedAt = performance.now();
    stats.started += 1;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method: 'GET',
            signal: controller.signal,
            cache: 'no-store'
        });

        stats.completed += 1;
        stats.durations.push(performance.now() - startedAt);
        if (!response.ok) stats.errors += 1;
        await response.arrayBuffer();
    } catch (error) {
        stats.errors += 1;
    } finally {
        clearTimeout(timeout);
    }
}

// Calculates a percentile from the completed request durations.
function percentile(values, percentileValue) {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((left, right) => left - right);
    const index = Math.min(
        sorted.length - 1,
        Math.ceil((percentileValue / 100) * sorted.length) - 1
    );
    return sorted[index];
}

// Prints a compact report for one completed ramp stage.
function printStageReport(stats, stageNumber) {
    const average = stats.durations.length === 0
        ? 0
        : stats.durations.reduce((sum, value) => sum + value, 0) / stats.durations.length;

    console.log(
        `Stage ${stageNumber}: ${stats.rps} RPS | ` +
        `${stats.completed}/${stats.started} completed | ` +
        `${stats.errors} errors | ` +
        `avg ${average.toFixed(0)} ms | ` +
        `p95 ${percentile(stats.durations, 95).toFixed(0)} ms`
    );
}

// Runs one stage at a fixed request rate without exceeding the configured target.
async function runStage(url, timeoutMs, rps, seconds, stageNumber) {
    const stats = createStageStats(rps);
    const intervalMs = 1000 / rps;
    const endAt = Date.now() + (seconds * 1000);
    const requests = [];

    while (Date.now() < endAt) {
        requests.push(sendRequest(url, timeoutMs, stats));
        await new Promise(resolve => setTimeout(resolve, intervalMs));
    }

    await Promise.all(requests);
    printStageReport(stats, stageNumber);
}

// Runs progressively stronger stages until the total duration is reached.
async function runRamp(options) {
    const startedAt = Date.now();
    let stageNumber = 1;
    let rps = options.startRps;
    let remainingSeconds = options.durationSeconds;

    console.log(`Starting read-only ramp test against ${options.url}`);
    console.log(`Ramp: ${options.startRps} -> ${options.maxRps} RPS every ${options.stageSeconds}s`);

    while (remainingSeconds > 0) {
        const stageSeconds = Math.min(options.stageSeconds, remainingSeconds);
        await runStage(options.url, options.timeoutMs, rps, stageSeconds, stageNumber);
        remainingSeconds = options.durationSeconds - ((Date.now() - startedAt) / 1000);
        rps = Math.min(rps + options.stepRps, options.maxRps);
        stageNumber += 1;
    }

    console.log('Ramp test completed.');
}

// Starts the CLI load test and reports configuration or request failures.
async function main() {
    try {
        const options = readOptions(process.argv.slice(2));
        await runRamp(options);
    } catch (error) {
        console.error(`Load test failed: ${error.message}`);
        process.exitCode = 1;
    }
}

main();