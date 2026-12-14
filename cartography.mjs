/** Canonical cartographic source selection for previews and both PDF paths.
 * Actual printed ground scale is independent of the chosen swisstopo artwork.
 * Auto selection retains the former native-series choice rule.
 */
export const OFFICIAL_MAP_SERIES=Object.freeze([
  {scale:10000,collection:'ch.swisstopo.landeskarte-farbe-10',wmts:'ch.swisstopo.landeskarte-farbe-10'},
  {scale:25000,collection:'ch.swisstopo.pixelkarte-farbe-pk25.noscale',wmts:'ch.swisstopo.pixelkarte-farbe-pk25.noscale'},
  {scale:50000,collection:'ch.swisstopo.pixelkarte-farbe-pk50.noscale',wmts:'ch.swisstopo.pixelkarte-farbe-pk50.noscale'},
  {scale:100000,collection:'ch.swisstopo.pixelkarte-farbe-pk100.noscale',wmts:'ch.swisstopo.pixelkarte-farbe-pk100.noscale'},
  {scale:200000,collection:'ch.swisstopo.pixelkarte-farbe-pk200.noscale',wmts:'ch.swisstopo.pixelkarte-farbe-pk200.noscale'},
  {scale:500000,collection:'ch.swisstopo.pixelkarte-farbe-pk500.noscale',wmts:'ch.swisstopo.pixelkarte-farbe-pk500.noscale'},
  {scale:1000000,collection:'ch.swisstopo.pixelkarte-farbe-pk1000.noscale',wmts:'ch.swisstopo.pixelkarte-farbe-pk1000.noscale'}
]);
export const fmtScale=s=>Number(s).toLocaleString('de-CH');
export function cartographyForScale(scale, requestedStyle='auto'){
  const target=Number(scale);
  // The print scale is physical geometry, NOT the cartographic artwork.
  if(!Number.isFinite(target)||target<100||target>2500000)
    throw new Error('Druckmassstab muss zwischen 1:100 und 1:2’500’000 liegen.');
  if(requestedStyle !== 'auto' && requestedStyle != null && requestedStyle !== ''){
    const selected=OFFICIAL_MAP_SERIES.find(item=>item.scale===Number(requestedStyle));
    if(!selected)throw new Error('Unbekanntes swisstopo-Kartenlayout.');
    return {...selected,exact:target===selected.scale,printScale:target,
      enlargement:selected.scale/target,label:`Landeskarte 1:${fmtScale(selected.scale)}`,manual:true};
  }
  // A smaller-print-scale series has been cartographically generalised more.
  // Avoid shrinking fine-scale lettering when a reasonably close coarser
  // series exists. Do NOT silently alter the requested physical print scale.
  let selected=OFFICIAL_MAP_SERIES[0],best=Infinity;
  for(const item of OFFICIAL_MAP_SERIES){
    const distance=Math.abs(Math.log(item.scale/target));
    const penalty=item.scale<target?1.45:1.0;
    const score=distance*penalty;
    if(score<best-1e-12){selected=item;best=score;}
  }
  return {...selected,exact:target===selected.scale,
    printScale:target,
    enlargement: selected.scale/target,
    label:`Landeskarte 1:${fmtScale(selected.scale)}`,manual:false};
}
export function cartographyDescription(style){
  if(style.exact)return `${style.label} (Kartenlayout) · Druckmassstab 1:${fmtScale(style.printScale)} · Signaturen in Originalgrösse.`;
  const pct=Math.round(style.enlargement*100);
  return `${style.label} (Kartenlayout) · Druckmassstab 1:${fmtScale(style.printScale)} · Signaturen ${pct} % ihrer Originalgrösse. Die Detailtiefe des gewählten Kartenwerks bleibt erhalten.`;
}
