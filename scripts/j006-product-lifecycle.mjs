import assert from 'node:assert/strict';
import { assertShopTarget } from './j00-shop-catalog.mjs';

export async function runJ006ProductLifecycle({projectName,base,admin,draft,read,readPublic,readImage,imageBytes,editMetadata,editVariant,blocked,upload,publish,openPublic,openAdmin,archiveCancel,archive,openMissing,screenshot}){
  assertShopTarget(projectName,base);
  assert.ok(admin.roles.includes('ADMIN')&&/^j006-[a-f0-9]{8}$/.test(draft.slug));
  assert.equal(draft.status,'DRAFT');
  assert.equal(draft.variants.length,1);
  assert.deepEqual(draft.images,[]);
  assert.ok(imageBytes.length>0);
  const initial=draft.variants[0];
  const metadata={name:draft.name+' modifié',category:draft.category+' modifiée',description:draft.description+' Mise à jour.'};
  const revised={...initial,label:'Édition spéciale',priceCents:2999,stock:5,active:true};
  async function current(){
    const rows=(await read(admin,'/api/admin/products')).filter(p=>p.id===draft.id);
    assert.equal(rows.length,1);
    assert.equal(rows[0].slug,draft.slug);
    return rows[0];
  }
  async function check(status,variant,images){
    const p=await current();
    assert.equal(p.status,status);
    for(const [key,value] of Object.entries(metadata))assert.equal(p[key],value);
    assert.deepEqual(p.variants,[variant]);
    assert.equal(p.images.length,images);
    return p;
  }
  async function hidden(){
    assert.equal(await readPublic(draft.slug,404),null);
  }
  await blocked('image');
  await editMetadata(metadata);
  await check('DRAFT',initial,0);
  await editVariant({...revised,active:false});
  await check('DRAFT',{...revised,active:false},0);
  await upload();
  const imaged=await check('DRAFT',{...revised,active:false},1);
  const image=imaged.images[0];
  assert.ok(image.id);
  assert.equal(image.mimeType,'image/png');
  assert.equal(image.sizeBytes,imageBytes.length);
  await blocked('variant');
  await hidden();
  await editVariant(revised);
  await check('DRAFT',revised,1);
  await publish();
  const published=await check('PUBLISHED',revised,1);
  assert.deepEqual(published.images,imaged.images);
  async function publicState(variant){
    const p=await readPublic(draft.slug,200);
    assert.equal(p.id,draft.id);
    assert.equal(p.name,metadata.name);
    assert.equal(p.category,metadata.category);
    assert.equal(p.description,metadata.description);
    assert.equal(p.fromPriceCents,variant.priceCents);
    assert.equal(p.availableStock,variant.stock);
    assert.deepEqual(p.variants,[variant]);
    assert.equal(p.images.length,1);
    assert.equal(p.images[0].id,image.id);
    const path='/api/products/'+encodeURIComponent(draft.id)+'/images/'+encodeURIComponent(image.id)+'/content';
    assert.equal(p.images[0].contentUrl,path);
    assert.deepEqual(await readImage(path),imageBytes,'Published image bytes changed');
    await openPublic(p,variant);
  }
  await publicState(revised);
  await screenshot('j006-product-published');
  await openAdmin();
  const empty={...revised,stock:0};
  await editVariant(empty);
  await check('PUBLISHED',empty,1);
  await publicState(empty);
  await screenshot('j006-product-out-of-stock');
  await openAdmin();
  const before=await current();
  await archiveCancel();
  assert.deepEqual(await current(),before,'Cancelled archive changed product');
  await archive();
  const archived=await check('ARCHIVED',empty,1);
  assert.deepEqual(archived.images,imaged.images);
  await hidden();
  await openMissing();
  await screenshot('j006-product-archived-public');
  await openAdmin('ARCHIVED');
  assert.deepEqual(await current(),archived);
  await screenshot('j006-product-archived-admin');
  console.log('[J00.6 Chrome] Product metadata/variant edits, image and active gates, real upload/publish, public stock zero, archive cancel/confirm and public 404: PASS');
}

export function createProductLifecycleBrowserActions({draft,imagePath,evaluate,waitUntil,command,journeyOpen,journeyScreenshot,apiResponses}){
  const api='/api/admin/products/'+encodeURIComponent(draft.id);
  const publicApi='/api/products/'+encodeURIComponent(draft.slug);
  const route='/boutique/produit/'+encodeURIComponent(draft.slug);
  // Slug is restricted to the synthetic fixture before the recipe runs.
  const cards='[...document.querySelectorAll(".admin-products__card")].filter(c=>c.querySelector(".admin-products__metadata input[name=slug]")?.value==='+JSON.stringify(draft.slug)+'||c.querySelector("header p")?.textContent.split(" · ").includes('+JSON.stringify(draft.slug)+'))';
  const cardPredicate=expression=>'(()=>{const cards='+cards+';if(cards.length!==1)return false;const c=cards[0];return '+expression+';})()';
  const waitCard=(label,expression)=>waitUntil(label,cardPredicate(expression),120);
  const status=state=>'c.querySelector(".admin-products__status--'+state.toLowerCase()+'")!==null';
  const observed=(start,path,code)=>assert.ok(apiResponses.slice(start).some(r=>r.path===path&&r.status===code),'Missing browser HTTP '+code+' '+path);
  async function click(selector,label){
    const expression='(()=>{const cards='+cards+';if(cards.length!==1)return false;const b=[...cards[0].querySelectorAll('+JSON.stringify(selector)+')].find(x=>x.textContent.trim()==='+JSON.stringify(label)+');if(!b||b.disabled)return false;b.click();return true;})()';
    assert.equal(await evaluate(expression),true,'Missing enabled '+label);
  }
  async function fill(selector,values,active){
    const expression='(()=>{const cards='+cards+';if(cards.length!==1)return false;const f=cards[0].querySelector('+JSON.stringify(selector)+');if(!f)return false;'+
      'for(const [name,value] of Object.entries('+JSON.stringify(values)+')){const el=f.elements.namedItem(name);if(!el)return false;const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));}'+
      (active===undefined?'':'const checkbox=f.elements.namedItem("active");if(!checkbox)return false;if(checkbox.checked!=='+JSON.stringify(active)+')checkbox.click();')+'return true;})()';
    assert.equal(await evaluate(expression),true,'Missing exact edit fields');
  }
  return {
    blocked:async reason=>{
      const text=reason==='image'?'Sélectionnez au moins une image avant publication.':'1 image(s)';
      await waitCard('J00.6 publication gate '+reason,'[...c.querySelectorAll("footer button")].some(b=>b.textContent.trim()==="Publier"&&b.disabled)&&c.innerText.includes('+JSON.stringify(text)+')');
    },
    editMetadata:async fields=>{
      const start=apiResponses.length;
      await fill('.admin-products__metadata',fields);
      await click('.admin-products__metadata button[type=submit]','Enregistrer les informations');
      await waitCard('J00.6 metadata saved','c.querySelector("header h2")?.textContent.trim()==='+JSON.stringify(fields.name));
      observed(start,api,200);
    },
    editVariant:async variant=>{
      const start=apiResponses.length;
      await fill('.admin-products__existing-variants form',{label:variant.label,price:(variant.priceCents/100).toFixed(2),stock:String(variant.stock)},variant.active);
      await click('.admin-products__existing-variants button[type=submit]','Mettre à jour');
      await waitCard('J00.6 updated variant persisted','c.querySelector(".admin-products__existing-variants small")?.textContent.includes('+JSON.stringify(variant.stock+' en stock')+')&&!c.querySelector(".admin-products__existing-variants button[type=submit]")?.disabled&&c.querySelector(".admin-products__existing-variants input[name=active]")?.checked==='+JSON.stringify(variant.active)+'&&(!c.querySelector(".admin-products__status--draft")||!c.querySelector("header p")?.textContent.includes("1 image(s)")||[...c.querySelectorAll("footer button")].some(b=>b.textContent.trim()==="Publier"&&b.disabled==='+JSON.stringify(!variant.active)+'))');
      observed(start,api+'/variants/'+encodeURIComponent(variant.id),200);
    },
    upload:async()=>{
      const root=await command('DOM.getDocument',{depth:-1,pierce:true});
      const selector='.admin-products__card:has(.admin-products__metadata input[name=slug][value="'+draft.slug+'"]) .admin-products__images input[type=file]';
      const input=await command('DOM.querySelector',{nodeId:root.root.nodeId,selector});
      assert.ok(input.nodeId,'Missing exact image file input');
      await command('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[imagePath]});
      await waitCard('J00.6 selected real file','c.querySelector(".admin-products__images input[type=file]")?.files.length===1');
      const start=apiResponses.length;
      await click('.admin-products__images button[type=submit]','Remplacer les images');
      await waitCard('J00.6 stored image','c.querySelector("header p")?.textContent.includes("1 image(s)")');
      observed(start,api+'/images',200);
    },
    publish:async()=>{
      const start=apiResponses.length;
      await click('footer button','Publier');
      await waitCard('J00.6 published card',status('PUBLISHED')+'&&c.querySelector("header a")?.getAttribute("href")==='+JSON.stringify(route));
      observed(start,api+'/publish',200);
    },
    openPublic:async(p,variant)=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.pm-real-product-detail','J00.6 public product',p.name);
      const ready='(()=>{const c=document.querySelector(".pm-real-product-detail");if(!c)return false;const img=c.querySelector(".pm-real-product-gallery__stage img");const v=c.querySelector(".pm-product-variant");const q=[...c.querySelectorAll(".pm-product-cart-action select option")].map(o=>Number(o.value));'+
        'return c.querySelector("h1")?.textContent.trim()==='+JSON.stringify(p.name)+'&&c.innerText.includes('+JSON.stringify(p.description)+')&&!!img&&img.complete&&img.naturalWidth>0&&v?.innerText.includes('+JSON.stringify(variant.sku)+')&&v?.querySelector("input")?.disabled==='+JSON.stringify(variant.stock===0)+'&&JSON.stringify(q)==='+JSON.stringify(JSON.stringify(Array.from({length:variant.stock},(_,i)=>i+1)))+'&&c.querySelector(".pm-product-cart-action button")?.disabled==='+JSON.stringify(variant.stock===0)+';})()';
      await waitUntil('J00.6 public variant and quantity state',ready,120);
      observed(start,publicApi,200);
    },
    openAdmin:async(state='PUBLISHED')=>{
      const start=apiResponses.length;
      await journeyOpen('/admin/boutique','.admin-products__list','J00.6 return admin');
      await waitCard('J00.6 exact admin card',status(state)+(state==='ARCHIVED'?'&&!c.querySelector(".admin-products__metadata, .admin-products__images, footer button")':''));
      observed(start,'/api/admin/products',200);
    },
    archiveCancel:async()=>{
      const start=apiResponses.length;
      await click('footer button','Archiver');
      await waitCard('J00.6 archive confirmation','!!c.querySelector(".admin-products__archive-confirm")');
      await click('.admin-products__archive-confirm button','Annuler');
      await waitCard('J00.6 archive cancelled',status('PUBLISHED')+'&&!c.querySelector(".admin-products__archive-confirm")');
      assert.equal(apiResponses.slice(start).some(r=>r.path===api+'/archive'&&r.status===200),false);
    },
    archive:async()=>{
      const start=apiResponses.length;
      await click('footer button','Archiver');
      await waitCard('J00.6 archive confirmation','!!c.querySelector(".admin-products__archive-confirm")');
      await click('.admin-products__archive-confirm button','Confirmer l’archivage');
      await waitCard('J00.6 archived card',status('ARCHIVED'));
      observed(start,api+'/archive',200);
    },
    openMissing:async()=>{
      const start=apiResponses.length;
      await journeyOpen(route,'.pm-prototype-empty','J00.6 archived product unavailable');
      await waitUntil('J00.6 archived product missing','document.querySelector(".pm-prototype-empty h1")?.textContent.trim()==="Ce produit n’est pas publié."&&!document.querySelector(".pm-real-product-detail")',120);
      observed(start,publicApi,404);
    },
    screenshot:journeyScreenshot,
  };
}
