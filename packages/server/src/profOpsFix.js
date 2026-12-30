const fs=require('fs');
const f='packages/server/src/game.ts';
const lines=fs.readFileSync(f,'utf8').split(/\r?\n/);
const idx=lines.findIndex(l=>l.includes("delete ch['СЃС‚Р°Р¶']"));
console.log('idx',idx);
lines.splice(idx,2,"      // стаж is per-entry; nothing to delete at character level");
fs.writeFileSync(f, lines.join('\n'));
console.log('done');
