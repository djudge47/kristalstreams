// Pure validation only. No network, provider credentials, or writes.
function ids(values) {
  if (!Array.isArray(values) || !values.length || values.length > 10000 ||
      values.some(v => !Number.isSafeInteger(v) || v <= 0) ||
      new Set(values).size !== values.length) throw new Error('Invalid bouquet selection');
  return [...values].sort((a,b)=>a-b);
}
export function reviewBouquetSelection({current, allowed, selected} = {}) {
  const original = ids(current), catalog = new Set(ids(allowed)), proposed = ids(selected);
  if (original.some(v=>!catalog.has(v)) || proposed.some(v=>!catalog.has(v)))
    throw new Error('Bouquet outside verified package');
  return {original, proposed, added:proposed.filter(v=>!original.includes(v)),
    removed:original.filter(v=>!proposed.includes(v)),
    changed:JSON.stringify(original)!==JSON.stringify(proposed),
    providerWrites:false, creditsSpent:0};
}
