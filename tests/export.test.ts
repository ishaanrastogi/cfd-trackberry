import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { makeXlsx } from '../src/services/exportZip';

describe('xlsx writer', () => {
  it('writes a valid workbook with sheets, numbers, text and escaping', () => {
    const x = makeXlsx([{ name: 'Summary', rows: [['Field', 'Value'], ['Name', 'Lap <1> & "fast"'], ['Laps', 3]] }, { name: 'Data/raw', rows: [['a', 'b'], [1.5, true]] }]);
    const files = unzipSync(x);
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/styles.xml']));
    const wb = strFromU8(files['xl/workbook.xml']);
    expect(wb).toContain('name="Summary"');
    expect(wb).toContain('name="Data raw"'); // "/" not allowed in sheet names
    const s1 = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(s1).toContain('Lap &lt;1&gt; &amp; &quot;fast&quot;');
    expect(s1).toContain('<c r="B3"><v>3</v></c>');
    expect(strFromU8(files['xl/worksheets/sheet2.xml'])).toContain('t="b"');
  });
});
