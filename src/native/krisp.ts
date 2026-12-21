import type { Bytes } from "../shared/binary.ts";

// Ported from DiscordPhoenixInstallerBuilder (src/lib/native/extras). Noise
// suppression fails because Krisp refuses to load in a host whose code
// signature no longer validates, which is always true after patching.

// Byte patterns: `??` is a wildcard and `|` marks the byte to patch.
function compile(pattern: string) {
    const tokens: (number | null)[] = [];
    let cursor = 0;
    for (const token of pattern.trim().split(/\s+/)) {
        if (token === "|") {
            cursor = tokens.length;
        } else {
            tokens.push(token === "??" ? null : parseInt(token, 16));
        }
    }
    return { tokens, cursor };
}

function find(bytes: Bytes, pattern: string) {
    const { tokens, cursor } = compile(pattern);
    const first = tokens[0] as number;
    const matches: number[] = [];
    for (let index = bytes.indexOf(first); index >= 0; index = bytes.indexOf(first, index + 1)) {
        if (index + tokens.length > bytes.length) {
            break;
        }
        if (tokens.every((token, offset) => token === null || bytes[index + offset] === token)) {
            matches.push(index + cursor);
        }
    }
    return matches;
}

// The x64 check fills a WINTRUST_DATA block (or the Unix equivalent), calls the
// verifier, then tests the result. `85 FF`/`85 DB` is `test r15d, r15d`/
// `test ebx, ebx`; rewriting the opcode to `31` (`xor`) zeroes the flags so the
// signature looks valid. Newer compilers moved the arguments into other registers.
const hostChecks = [
    "6A 02 58 89 47 30 48 89 F1 4C 89 EA 49 89 F8 FF D3 45 | 85 FF 74",
    "44 89 6F 30 48 C7 C1 FF FF FF FF 4C 89 FA 49 89 F8 41 FF D4 | 85 DB 0F 84"
];

function findHostChecks(bytes: Bytes) {
    return hostChecks.flatMap(pattern => find(bytes, pattern));
}

// The same sites after patching (`xor` instead of `test`), so re-runs are no-ops.
function isHostPatched(bytes: Bytes) {
    return hostChecks.some(pattern => find(bytes, pattern.replace("| 85", "| 31")).length > 0);
}

/**
 * Older builds run the check in the executable. Returns false when the
 * executable has no check, which means it moved into the media core library.
 */
export function patchKrispHost(bytes: Bytes) {
    const matches = findHostChecks(bytes);
    if (matches.length > 1) {
        throw new Error(`The Krisp signature patch matches ${matches.length} places in this build.`);
    }
    if (matches.length) {
        bytes[matches[0]] = 0x31;
    }
    return matches.length === 1 || isHostPatched(bytes);
}

// macOS media core: both slices call SecStaticCodeCheckValidity, then a zero
// return stores 2 (allowed). These are the instructions right after the call.
const x64MediaCoreCheck = "3D 0A FA FE FF 74 ?? 3D 16 FA FE FF 74 ?? 85 C0 75 ?? 48 C7 03 02 00 00 00";
const armMediaCoreCheck = "08 40 40 11 1F D9 17 31";

/**
 * Newer builds moved the check into discord_media_core.dll (Windows) or
 * libdiscord_media_core.dylib (macOS). Linux has no check. This file must
 * contain the check, so a miss is an error.
 */
export function patchKrispMediaCore(bytes: Bytes) {
    if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
        const matches = findHostChecks(bytes);
        if (!matches.length && isHostPatched(bytes)) {
            return;
        }
        if (matches.length !== 1) {
            throw new Error(
                matches.length
                    ? `The Krisp media patch matches ${matches.length} places in this build.`
                    : "The Krisp media patch does not match this build."
            );
        }
        bytes[matches[0]] = 0x31;
        return;
    }

    const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const arm = find(bytes, armMediaCoreCheck);
    const x64 = find(bytes, x64MediaCoreCheck);
    if (!arm.length && !x64.length) {
        throw new Error("The Krisp media patch does not match this build.");
    }
    if (arm.length > 1 || x64.length > 1) {
        throw new Error(`The Krisp media patch matches ${Math.max(arm.length, x64.length)} places in this build.`);
    }
    for (const match of arm) {
        const call = match - 4;
        if (call >= 0 && words.getUint32(call, true) === 0x52800000) {
            continue;
        }
        if (call < 0 || (words.getUint32(call, true) & 0xfc000000) >>> 0 !== 0x94000000) {
            throw new Error("The Krisp media patch found an unexpected ARM64 call site.");
        }
        // bl SecStaticCodeCheckValidity -> mov w0, #0
        words.setUint32(call, 0x52800000, true);
    }
    for (const match of x64) {
        const call = match - 5;
        if (call >= 0 && [0x31, 0xc0, 0x90, 0x90, 0x90].every((byte, offset) => bytes[call + offset] === byte)) {
            continue;
        }
        if (call < 0 || bytes[call] !== 0xe8) {
            throw new Error("The Krisp media patch found an unexpected x64 call site.");
        }
        // call SecStaticCodeCheckValidity -> xor eax, eax; nop; nop; nop
        bytes.set([0x31, 0xc0, 0x90, 0x90, 0x90], call);
    }
}

export function isMediaCore(path: string) {
    return /(^|[\\/])(lib)?discord_media_core\.(dll|dylib)$/i.test(path);
}
