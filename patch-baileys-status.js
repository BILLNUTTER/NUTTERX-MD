
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const baileysFile = path.join(
    rootDir,
    'node_modules',
    '@whiskeysockets',
    'baileys',
    'lib',
    'Socket',
    'messages-recv.js'
);

const STATUS_HANDLER = `    const handleStatus = async (node) => {
        const hasDecryptablePayload =
            Array.isArray(node.content) &&
            node.content.some(child =>
                (child.tag === 'enc' || child.tag === 'plaintext') &&
                child.content instanceof Uint8Array
            );

        if (!hasDecryptablePayload) {
            await sendMessageAck(node);
            return;
        }

        await handleMessage(node);
    };
`;

const STATUS_HANDLER_PATTERN =
    /^[ \t]*const handleStatus = async \(node\) => \{/gm;

const STATUS_ENTRY_PATTERN =
    /^[ \t]*\['status',\s*handleStatus\],[ \t]*$/gm;

const STATUS_LISTENER_PATTERN =
    /^[ \t]*ws\.on\('CB:status',\s*async\s*\(node\)\s*=>\s*\{/gm;

function countMatches(content, pattern) {
    return [...content.matchAll(pattern)].length;
}

function insertAfterOnce(content, pattern, insertion, description) {
    const matches = [...content.matchAll(pattern)];

    if (matches.length !== 1) {
        throw new Error(
            `${description}: expected exactly one insertion point, found ${matches.length}.`
        );
    }

    const match = matches[0];
    const position = match.index + match[0].length;

    return (
        content.slice(0, position) +
        insertion +
        content.slice(position)
    );
}

async function patchBaileysStatus() {
    console.log('[NUTTERX-MD] Checking Baileys status support...');

    let content;

    try {
        content = await fs.readFile(baileysFile, 'utf8');
    } catch {
        throw new Error(
            'Baileys messages-recv.js was not found. Check the installed Baileys version.'
        );
    }

    let changed = false;

    // --------------------------------------------------
    // 1. Ensure the dedicated status handler exists.
    // --------------------------------------------------

    const handlerCount = countMatches(
        content,
        STATUS_HANDLER_PATTERN
    );

    if (handlerCount === 0) {
        const callHandlerPattern =
            /^[ \t]*const handleCall = async \(node\) => \{/m;

        content = insertAfterOnce(
            content,
            callHandlerPattern,
            STATUS_HANDLER,
            'Status handler'
        );

        changed = true;

        console.log('[NUTTERX-MD] Added status handler.');
    } else if (handlerCount === 1) {
        console.log('[NUTTERX-MD] Status handler already exists.');
    } else {
        throw new Error(
            `Expected one status handler, found ${handlerCount}.`
        );
    }

    // --------------------------------------------------
    // 2. Ensure status is registered in offline processor.
    // --------------------------------------------------

    const offlineEntryCount = countMatches(
        content,
        STATUS_ENTRY_PATTERN
    );

    if (offlineEntryCount === 0) {
        const messageEntryPattern =
            /^[ \t]*\['message',\s*handleMessage\],[ \t]*$/m;

        content = insertAfterOnce(
            content,
            messageEntryPattern,
            '\n        [\'status\', handleStatus],',
            'Offline status processor'
        );

        changed = true;

        console.log('[NUTTERX-MD] Registered offline status processing.');
    } else if (offlineEntryCount === 1) {
        console.log('[NUTTERX-MD] Offline status processing already exists.');
    } else {
        throw new Error(
            `Expected one offline status entry, found ${offlineEntryCount}.`
        );
    }

    // --------------------------------------------------
    // 3. Ensure the WebSocket status listener exists.
    // --------------------------------------------------

    const listenerCount = countMatches(
        content,
        STATUS_LISTENER_PATTERN
    );

    if (listenerCount === 0) {
        const messageListenerPattern =
            /^[ \t]*ws\.on\('CB:message',\s*async\s*\(node\)\s*=>\s*\{/m;

        content = insertAfterOnce(
            content,
            messageListenerPattern,
            `\n${STATUS_LISTENER}`,
            'Status WebSocket listener'
        );

        changed = true;

        console.log('[NUTTERX-MD] Registered status listener.');
    } else if (listenerCount === 1) {
        console.log('[NUTTERX-MD] Status listener already exists.');
    } else {
        throw new Error(
            `Expected one status listener, found ${listenerCount}.`
        );
    }

    // --------------------------------------------------
    // 4. Validate the completed patch.
    // --------------------------------------------------

    const checks = [
        {
            name: 'status handler',
            pattern: STATUS_HANDLER_PATTERN
        },
        {
            name: 'offline status entry',
            pattern: STATUS_ENTRY_PATTERN
        },
        {
            name: 'status WebSocket listener',
            pattern: STATUS_LISTENER_PATTERN
        }
    ];

    for (const check of checks) {
        const count = countMatches(content, check.pattern);

        if (count !== 1) {
            throw new Error(
                `Patch validation failed: ${check.name} occurs ${count} times.`
            );
        }
    }

    // --------------------------------------------------
    // 5. Save only after all checks pass.
    // --------------------------------------------------

    if (changed) {
        await fs.writeFile(baileysFile, content, 'utf8');

        console.log(
            '[NUTTERX-MD] Baileys status patch applied successfully.'
        );
    } else {
        console.log(
            '[NUTTERX-MD] Baileys status patch is already up to date.'
        );
    }
}

patchBaileysStatus().catch((error) => {
    console.error(
        '[NUTTERX-MD] Baileys status patch failed:',
        error.message
    );

    process.exitCode = 1;
});
