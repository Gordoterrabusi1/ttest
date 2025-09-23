/** Code.gs – 6 hojas formateadas: Local_* y Online_*
 *  Bloques por artículo con estilo profesional (como la maqueta)
 */

const SECRET = '938DI2J81SJUVVMWN';            // == wrangler.toml
const SPREADSHEET_ID = '1VWkx-B0ZD2RKdSHLCgp5ostx1uBCCHeVa90NuVRFrEk';    // entre /d/ y /edit

const PAL = {
  NUEVO: {
    hdr:  '#2F855A', hdrTxt:'#FFFFFF', band:'#E6F4EA',
    zebra:['#FFFFFF','#F2F9F4'], totalHdr:'#1E6B45', totalHdrTxt:'#FFFFFF',
    side:'#CDE6C3', sideTxt:'#0B3D2E', border:'#1E6B45', title:'#124D35'
  },
  REPOSICION: {
    hdr:'#B7791F', hdrTxt:'#FFFFFF', band:'#FFF3D6',
    zebra:['#FFFFFF','#FFF9EA'], totalHdr:'#8B5E16', totalHdrTxt:'#FFFFFF',
    side:'#F8E0A6', sideTxt:'#5B3B07', border:'#8B5E16', title:'#6C470F'
  },
  STOCK: {
    hdr:'#2B6CB0', hdrTxt:'#FFFFFF', band:'#E6F0FA',
    zebra:['#FFFFFF','#F3F7FD'], totalHdr:'#1E4E84', totalHdrTxt:'#FFFFFF',
    side:'#C9DAF8', sideTxt:'#102B5C', border:'#1E4E84', title:'#173B66'
  }
};

function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet() { return json({ ok:true }); }

function doPost(e) {
  try {
    const body = JSON.parse(e?.postData?.contents || '{}');
    if (!body?.secret || body.secret !== SECRET) return json({ ok:false, error:'forbidden' });
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    writeSide(ss, 'Local_Nuevo',       body.local?.NUEVO || [],       'NUEVO');
    writeSide(ss, 'Local_Reposicion',  body.local?.REPOSICION || [],  'REPOSICION');
    writeSide(ss, 'Local_Stock',       body.local?.STOCK || [],       'STOCK');
    writeSide(ss, 'Online_Nuevo',      body.online?.NUEVO || [],      'NUEVO');
    writeSide(ss, 'Online_Reposicion', body.online?.REPOSICION || [], 'REPOSICION');
    writeSide(ss, 'Online_Stock',      body.online?.STOCK || [],      'STOCK');
    return json({ ok:true });
  } catch(err) {
    return json({ ok:false, error:String(err) });
  }
}

function writeSide(ss, sheetName, items, labelKey) {
  const sh = ensureSheet(ss, sheetName);
  sh.clear({ contentsOnly:true });
  sh.setHiddenGridlines(true);
  sh.setRowHeights(1, sh.getMaxRows(), 22);
  // ancho base
  sh.setColumnWidth(1, 140);
  let r = 1;
  if (!items.length) {
    sh.getRange(r,1).setValue('Sin datos')
      .setFontFamily('Arial').setFontWeight('bold').setFontSize(12).setFontColor('#6B7280');
    return;
  }
  items.forEach(it => { r = drawBlock(sh, r, it, labelKey) + 2; });
}

function ensureSheet(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  return sh;
}

function drawBlock(sh, r0, it, labelKey) {
  const P = PAL[labelKey] || PAL.NUEVO;
  const name  = String(it?.name || '').trim();
  const code  = String(it?.code || '').trim();
  const corte = String(it?.corte || '').trim();
  const sizes = Array.isArray(it?.sizes) ? it.sizes.slice() : [];
  const colours = Array.isArray(it?.colours) ? it.colours.slice() : [];
  const q = it?.q || {};

  const colColours = 1;
  const colFirstSize = colColours + 1;
  const colLastSize  = colFirstSize + Math.max(0, sizes.length - 1);
  const colRowTotal  = colLastSize + 1;
  const colGrand     = colRowTotal + 1;
  const tableCols    = colRowTotal;
  if (sizes.length) sh.setColumnWidths(colFirstSize, sizes.length, 60);
  sh.setColumnWidth(colRowTotal,70);
  sh.setColumnWidth(colGrand,100);

  // Título + sub
  sh.getRange(r0,1,1,colGrand).merge()
    .setValue(`${name.toUpperCase()}   [${labelKey === 'REPOSICION' ? 'REPOSICIÓN' : labelKey}]`)
    .setFontFamily('Arial').setFontSize(13).setFontWeight('bold').setFontColor(P.title)
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.getRange(r0+1,1,1,colGrand).merge()
    .setValue(`ART: ${code || '-'}    CORTE: ${corte || '-'}`)
    .setFontFamily('Arial').setFontSize(10).setFontWeight('bold').setFontColor('#111827')
    .setHorizontalAlignment('left').setVerticalAlignment('middle');
  sh.getRange(r0,1,2,colGrand).setBackground(P.band);

  // Header
  let r = r0+2;
  const header = ['COLORES', ...sizes, 'TOTAL'];
  sh.getRange(r,1,1,header.length).setValues([header])
    .setBackground(P.hdr).setFontColor(P.hdrTxt)
    .setFontFamily('Arial').setFontSize(10).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle');

  // Body
  const body = [];
  const colTotals = sizes.map(()=>0);
  let grand = 0;
  for (const c of colours) {
    const row = [c];
    let rtot = 0;
    sizes.forEach((s, i) => {
      const v = Number(q?.[c]?.[s] || 0);
      row.push(v);
      rtot += v;
      colTotals[i] += v;
    });
    row.push(rtot);
    grand += rtot;
    body.push(row);
  }
  if (body.length) {
    const rng = sh.getRange(r+1,1,body.length,header.length);
    rng.setValues(body)
       .setFontFamily('Arial').setFontSize(10)
       .setHorizontalAlignment('center').setVerticalAlignment('middle')
       .setNumberFormat('0');
    // Zebra
    const zebra = [];
    for (let i=0;i<body.length;i++) {
      zebra.push(new Array(header.length).fill(P.zebra[i%2]));
    }
    rng.setBackgrounds(zebra);
  }

  // Totales
  const totalRow = r + body.length + 1;
  const totals = ['TOTALES', ...colTotals, grand];
  sh.getRange(totalRow,1,1,totals.length).setValues([totals])
    .setBackground(P.totalHdr).setFontColor(P.totalHdrTxt)
    .setFontFamily('Arial').setFontSize(10).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setNumberFormat('0');

  // Gran total a la derecha
  sh.getRange(r, colGrand, (totalRow - r + 1), 1).merge()
    .setValue(grand)
    .setBackground(P.side).setFontColor(P.sideTxt)
    .setFontFamily('Arial').setFontSize(16).setFontWeight('bold')
    .setHorizontalAlignment('center').setVerticalAlignment('middle')
    .setNumberFormat('0');

  // Bordes exteriores
  sh.getRange(r0,1,(totalRow - r0 + 1),colGrand)
    .setBorder(true,true,true,true,true,true,P.border,SpreadsheetApp.BorderStyle.SOLID_THICK);

  // Rejilla de tabla
  sh.getRange(r,1,(totalRow - r + 1),tableCols)
    .setBorder(true,true,true,true,true,true,'#9CA3AF',SpreadsheetApp.BorderStyle.SOLID);

  // Alturas
  sh.setRowHeights(r0,(totalRow - r0 + 1),24);
  sh.setRowHeights(r0,2,26);
  sh.setRowHeights(r,1,26);
  sh.setRowHeights(totalRow,1,26);

  return totalRow;
}