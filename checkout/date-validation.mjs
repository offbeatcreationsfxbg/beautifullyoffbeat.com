// Pure validation; caller must load the current published catalog from the database.
export function validateDate(config, input) {
  if (!config || !input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid date.');
  const pick=(items,name)=>{const item=items.find(x=>x.enabled===true&&x.name===name);if(!item)throw Error('Selection unavailable.');return item};
  const price=x=>{if(!Number.isSafeInteger(x.priceCents)||x.priceCents<0||x.priceCents>1000000)throw Error('Price unavailable.');return x.priceCents};
  const tier=pick(config.tiers,input.tier);
  const edition=config.editions.find(x=>x.name===input.edition);if(!edition)throw Error('Invalid edition.');
  const mood=pick(config.moods,input.mood);
  if(!['Perfect Match','Mix & Match','Surprise Me'].includes(input.mode))throw Error('Invalid fragrance mode.');
  const scent=v=>{const x=config.fragrances.find(x=>x.enabled===true&&x.name+' — '+x.scent===v);if(!x)throw Error('Fragrance unavailable.');return x.id};
  const fragrances={};
  if(input.mode==='Perfect Match')fragrances.match=scent(input.scent);
  if(input.mode==='Mix & Match'){fragrances.soap=scent(input.soap);fragrances.treat=scent(input.treat);if(tier.slots.some(x=>x.type==='pampering'))fragrances.pamper=scent(input.pamper)}
  if(!Array.isArray(input.extras)||input.extras.length>config.upgrades.length||new Set(input.extras).size!==input.extras.length)throw Error('Invalid upgrades.');
  const extras=input.extras.map(n=>pick(config.upgrades,n));
  const clean=(key,max=500)=>{const v=input[key]??'';if(typeof v!=='string'||v.length>max)throw Error('Invalid '+key);return v.trim()};
  const preferences={avoid:clean('avoid'),ingredients:clean('ingredients'),food:clean('food'),notes:clean('notes'),gift:input.gift===true,message:input.gift===true?clean('message'):''};
  if(extras.some(x=>x.name==='Personalized engraved keepsake'))preferences.engraving=clean('engraving',30);
  if(extras.some(x=>x.name==='Mystery romance novel')){preferences.genre=clean('genre',80);preferences.spice=clean('spice',80);preferences.bookAvoid=clean('bookAvoid');preferences.standalone=input.standalone===true}
  return {name:'Blind Date with Myself — '+tier.name,quantity:1,unitCents:price(tier)+extras.reduce((n,x)=>n+price(x),0),customization:{tier:tier.id,edition:edition.id,mode:input.mode,fragrances,mood:mood.name,upgrades:extras.map(x=>({id:x.id,name:x.name,priceCents:price(x)})),slots:tier.slots,mysteryGoodies:tier.mysteryGoodies,preferences}};
}
