/**
 * mv-xlsx.js — MV.xlsx, the Excel files that teachers download: the grade file,
 * the Team Leaderboard and the team list.
 *
 * They were CSV. A Greek Excel separates columns with ";", so it showed each
 * line of a comma file in one column, and Excel guesses at a CSV's text: a
 * grade "10/20" became a date and a code "007" became 7. A workbook says what
 * each cell is, so the file opens the same everywhere. The research exports
 * stay CSV (MV.csv in mv-core.js): statistics software reads those.
 *
 * Loaded after mv-core.js by the two pages with such a button, hub.html and
 * analytics/teacher-dashboard.html. No library and no request: a workbook is a
 * ZIP of a few XML files, and a ZIP may hold them uncompressed.
 *
 *   MV.xlsx.build(sheet, rows)              the file's bytes
 *   MV.xlsx.download(filename, sheet, rows) hands it to the browser
 *
 * `rows` is an array of arrays; the first is the header, which stands out and
 * stays in view. A finite number is a number cell; null, undefined, '' and any
 * other number are an empty cell; anything else is text, exactly as it is. A
 * text cell is never run as a formula, so it needs no guard.
 */
(function (global) {
    'use strict';

    const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
    const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

    /**
     * Text for an XML part. Excel refuses the whole file for a character that
     * XML has no place for (a control character, half of an emoji), and reads
     * "_x0041_" in a cell as the letter A: there the underscore is escaped.
     */
    function xmlText(value) {
        return String(value).slice(0, 32767)    // the most that a cell holds
            .replace(/\r\n?/g, '\n')
            // eslint-disable-next-line no-control-regex
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
            .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : ''))
            .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
            .replace(/[&<>"]/g, (c) => ESCAPES[c]);
    }

    const isBlank = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));

    /** A, B … Z, AA … for the columns 0, 1 … */
    function columnName(index) {
        return (index > 25 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26);
    }

    function sheetXml(rows) {
        const widths = [];
        const lines = rows.map((row, r) => {
            const cells = row.map((value, c) => {
                if (isBlank(value)) return '';
                widths[c] = Math.max(widths[c] || 0, String(value).length);
                const at = ` r="${columnName(c)}${r + 1}"`;
                if (typeof value === 'number') return `<c${at}><v>${value}</v></c>`;
                // Styles 1 and 2 (stylesXml) are text cells: one that a teacher
                // opens and leaves in Excel stays text, "=1+1" too.
                return `<c${at} s="${r ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
            });
            return `<row r="${r + 1}">${cells.join('')}</row>`;
        });
        const cols = Array.from(widths, (width, c) =>
            `<col min="${c + 1}" max="${c + 1}" width="${Math.min(60, Math.ceil((width || 0) * 1.15) + 2)}" customWidth="1"/>`);
        return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView tabSelected="1" workbookViewId="0">` +
            '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
            (cols.length ? `<cols>${cols.join('')}</cols>` : '') + `<sheetData>${lines.join('')}</sheetData></worksheet>`;
    }

    /** The cell styles: 0 a number, 1 text ("@", number format 49), 2 the header. */
    function stylesXml() {
        const font = (bold) => `<font>${bold}<sz val="11"/><name val="Calibri"/><family val="2"/></font>`;
        const fill = (inside) => `<fill><patternFill ${inside}</fill>`;
        return `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2">${font('')}${font('<b/>')}</fonts>` +
            // The first two fills are Excel's own.
            `<fills count="3">${fill('patternType="none"/>')}${fill('patternType="gray125"/>')}` +
            `${fill('patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill>')}</fills>` +
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
            '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
            '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
            '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>' +
            '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    }

    function parts(sheet, rows) {
        // What Excel accepts as a sheet's name.
        const name = xmlText(String(sheet).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));
        const type = (part, kind) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
        const rel = (id, kind, target) => `<Relationship Id="${id}" Type="${RELS}/${kind}" Target="${target}"/>`;
        return [
            ['[Content_Types].xml', `${XML}<Types xmlns="${PACKAGE}/content-types">` +
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                '<Default Extension="xml" ContentType="application/xml"/>' +
                `${type('/xl/workbook.xml', 'sheet.main')}${type('/xl/worksheets/sheet1.xml', 'worksheet')}${type('/xl/styles.xml', 'styles')}</Types>`],
            ['_rels/.rels', `${XML}<Relationships xmlns="${PACKAGE}/relationships">${rel('rId1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`],
            ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
            ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${PACKAGE}/relationships">` +
                `${rel('rId1', 'worksheet', 'worksheets/sheet1.xml')}${rel('rId2', 'styles', 'styles.xml')}</Relationships>`],
            ['xl/styles.xml', stylesXml()],
            ['xl/worksheets/sheet1.xml', sheetXml(rows)],
        ];
    }

    function crc32(bytes) {
        let crc = ~0;
        for (const byte of bytes) {
            crc ^= byte;
            for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
        }
        return ~crc >>> 0;
    }

    /** Little-endian bytes of [size, value] pairs, the form of every ZIP record. */
    function record(...fields) {
        const bytes = [];
        for (const [size, value] of fields) for (let i = 0; i < size; i++) bytes.push((value >>> (8 * i)) & 0xFF);
        return Uint8Array.from(bytes);
    }

    /** A ZIP of [name, text] files, stored as they are. The names are plain ASCII. */
    function zip(files) {
        const utf8 = new TextEncoder();
        const body = [];
        const directory = [];
        let offset = 0;
        for (const [name, text] of files) {
            const path = utf8.encode(name);
            const data = utf8.encode(text);
            // Version 2.0, no flags, stored, 1 January 1980, checksum and sizes.
            const about = [[2, 20], [2, 0], [2, 0], [2, 0], [2, 0x21], [4, crc32(data)], [4, data.length], [4, data.length], [2, path.length], [2, 0]];
            directory.push(record([4, 0x02014B50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), path);
            const head = record([4, 0x04034B50], ...about);
            body.push(head, path, data);
            offset += head.length + path.length + data.length;
        }
        const size = directory.reduce((n, bytes) => n + bytes.length, 0);
        const all = [...body, ...directory,
            record([4, 0x06054B50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0])];
        const out = new Uint8Array(all.reduce((n, bytes) => n + bytes.length, 0));
        let at = 0;
        for (const bytes of all) { out.set(bytes, at); at += bytes.length; }
        return out;
    }

    function build(sheet, rows) {
        return zip(parts(sheet, rows));
    }

    function download(filename, sheet, rows) {
        const url = URL.createObjectURL(new Blob([build(sheet, rows)], { type: TYPE }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    const MV = global.MV = global.MV || {};
    MV.xlsx = { TYPE, build, download };

    if (typeof module !== 'undefined' && module.exports) module.exports = MV.xlsx;
})(typeof window !== 'undefined' ? window : globalThis);
