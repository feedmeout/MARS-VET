/**
 * Reads the Excel files that teachers download (MV.xlsx,
 * ar-app/js/shared/mv-xlsx.js), for the tests. The reader shares no code with
 * the writer; the format itself is checked in mv-xlsx.test.mjs.
 */
import { strict as assert } from 'node:assert';
import { crc32 } from 'node:zlib';
import { loadUmd, MV_CORE } from './source.mjs';

export const MV_XLSX = 'ar-app/js/shared/mv-xlsx.js';

/** window.MV with MV.xlsx, whose download hands the file to `save(file)`: { name, sheet, rows, bytes }. */
export function loadXlsxMV(save = () => {}) {
    const { MV } = loadUmd([MV_CORE, MV_XLSX], { TextEncoder });
    MV.xlsx.download = (name, sheet, rows) => save({ name, sheet, rows, bytes: MV.xlsx.build(sheet, rows) });
    return MV;
}

/** The rows as plain lines, a blank cell as nothing: what the teacher reads across. */
export const linesOf = (rows) => Array.from(rows, (row) => Array.from(row, (v) => (v ?? '')).join(','));

/** The files in a stored ZIP, by name, read from its directory as Excel does. */
export function unzip(bytes) {
    const buf = Buffer.from(bytes);
    const end = buf.length - 22;
    assert.equal(buf.readUInt32LE(end), 0x06054B50, 'the ZIP ends with its directory record');
    let at = buf.readUInt32LE(end + 16);
    assert.equal(at + buf.readUInt32LE(end + 12), end, 'the directory is where the record says');
    const files = {};
    for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
        assert.equal(buf.readUInt32LE(at), 0x02014B50);
        const [crc, size, full] = [16, 20, 24].map((o) => buf.readUInt32LE(at + o));
        const name = buf.toString('utf8', at + 46, at + 46 + buf.readUInt16LE(at + 28));
        const head = buf.readUInt32LE(at + 42);
        assert.equal(buf.readUInt32LE(head), 0x04034B50, name);
        assert.deepEqual([buf.readUInt16LE(at + 10), size], [0, full], name + ' is stored as it is');
        assert.deepEqual(buf.subarray(head + 4, head + 30), buf.subarray(at + 6, at + 32), name + ': both headers agree');
        const data = buf.subarray(head + 30 + name.length, head + 30 + name.length + size);
        assert.equal(crc32(data), crc, name + ': checksum');
        files[name] = data.toString('utf8');
        at += 46 + name.length;
    }
    return files;
}

const plain = (xml) => xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/_x([0-9A-Fa-f]{4})_/g, (m, hex) => String.fromCharCode(parseInt(hex, 16)));

/** The cells of the workbook's sheet, by address: a number, or text exactly as Excel shows it. */
export function cellsOf(bytes) {
    const xml = unzip(bytes)['xl/worksheets/sheet1.xml'];
    assert.doesNotMatch(xml, /<f[ >]/, 'no cell is a formula');
    const cells = {};
    for (const [, at, attrs, inside] of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>([\s\S]*?)<\/c>/g)) {
        const text = inside.match(/^<is><t xml:space="preserve">([\s\S]*)<\/t><\/is>$/);
        if (/t="inlineStr"/.test(attrs)) cells[at] = plain(text[1]);
        else cells[at] = Number(inside.match(/^<v>([^<]+)<\/v>$/)[1]);
    }
    return cells;
}
