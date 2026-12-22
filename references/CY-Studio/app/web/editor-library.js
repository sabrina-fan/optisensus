/* Project-local media picker and shared folder browser for book edits. */
'use strict';
(() => {
  const endpoint = '/api/editor/library';
  const media = (item, mode) => `/editor-library/${item.folder}/${item.id}/${mode}`;
  const tool = (label, glyph, fn) => button(label, glyph, fn, 'icon-only', true);
  const input = (type, hint, label = hint) => {
    const field = el('input');
    field.type = type; field.placeholder = hint; field.setAttribute('aria-label',label);
    return field;
  };
  const size = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1)+' MB' : Math.ceil(bytes / 1024)+' KB';

  window.mountEditorLibrary = (host, {project, onPick, onNotice}) => {
    let disposed = false, fetching = 0, waiting = false, picking = false, timer = 0;
    let sources = [], scroll = 0, folder = '', page = [], total = 0, syncing = false;
    let savedFilter = '';
    const currentFilter = () => JSON.stringify([folder,search.value.trim(),kind.value]);
    const root = el('div','','cy-lib'), expanded = el('dialog','','cy-lib-wide');
    const detail = el('dialog','','cy-lib-detail'), link = el('dialog','','cy-lib-link');
    const controls = el('div','','cy-lib-controls'), title = el('div','','cy-lib-title');
    const heading = el('strong','本地素材库');
    const enlarge = tool('展开素材库', 'expand', () => {
      scroll = material.scrollTop; savedFilter = currentFilter(); expanded.append(root); expanded.showModal();
      enlarge.hidden = true; minimize.hidden = false; material.scrollTop = 0; search.focus();
    });
    const minimize = tool('收起素材库','shrink', () => expanded.close());
    minimize.hidden = true;
    expanded.setAttribute('aria-label','浏览本地素材库');
    expanded.onclose = () => {
      if (disposed) return;
      host.append(root); enlarge.hidden = false; minimize.hidden = true; material.scrollTop = savedFilter===currentFilter()?scroll:0;
      enlarge.focus({preventScroll:true});
    };
    const add = button('连接文件夹','folder-plus',addFolder);
    title.append(heading, add, enlarge, minimize);
    const row = el('div','','cy-lib-folder');
    const source = el('select'); source.setAttribute('aria-label','素材文件夹');
    const refresh = tool('重新扫描文件夹','refresh-cw', () => change('rescan',{id:folder}));
    const unlink = tool('解除文件夹连接','unlink', () => {
      const item = sources.find(f=>f.id===folder);
      if (item && !item.builtin && confirm(`解除「${item.name}」的连接？原文件和工程中已导入的素材都会保留。`)) change('unlink',{id:folder});
    });
    row.append(source,refresh,unlink);
    const filter=el('div','','cy-lib-search');
    const search = input('search','搜索素材或文件名','搜索本地素材'); search.maxLength = 96;
    const kind=el('select'); kind.setAttribute('aria-label','素材类型');
    kind.append(new Option('全部',''),new Option('视频','video'),new Option('图片','image'));
    filter.append(icon('search'),search,kind);
    const summary=el('div','','cy-lib-summary'), count=el('span','正在读取素材…'), tags=el('div','','cy-lib-tags');
    for (const word of ['猫','狗','翻书']) {
      const chip=el('button',word); chip.type='button'; chip.onclick=()=>{
        search.value = word===search.value.trim()?'':word; query();
      };
      tags.append(chip);
    }
    summary.append(count,tags);
    const status=el('p','','cy-lib-msg'); status.setAttribute('role','status'); status.hidden=true;
    const grid=el('div','','cy-lib-grid');
    const more=button('加载更多','chevron-down',()=>query(true),'cy-lib-more'); more.hidden=true;
    const material = el('div','','cy-lib-items'); material.append(grid,more);
    controls.append(title,row,filter,summary,status); root.append(controls,material);
    host.replaceChildren(root); document.body.append(expanded,detail,link);
    function message(text='',error=true) {
      status.hidden=!text; status.textContent=text; status.classList.toggle('is-error',error);
    }
    function listSources() {
      const no = !sources.length;
      source.replaceChildren(new Option(no?'尚未连接文件夹':'全部文件夹',''));
      for(const f of sources) {
        const option = new Option(f.name+' · '+(f.scanning?'扫描中':f.count),f.id);
        option.title=f.path;source.append(option);
      }
      const active=sources.find(f=>f.id===folder);
      if(!active)folder='';
      source.value=folder; source.title=active?.path||'全部文件夹'; source.disabled=no||waiting;
      unlink.hidden=!active||active.builtin; unlink.disabled=waiting;
      refresh.disabled=no||waiting||!!(active?.scanning??syncing);
      refresh.title=active?'重新扫描此文件夹':'重新扫描全部文件夹';
      add.disabled=waiting;
    }
    function card(item) {
      const tile = el('article','','cy-lib-item');
      const view = el('button','','cy-lib-view'); view.type='button'; view.title='预览：'+item.relative;
      const name=item.label||item.name;
      view.setAttribute('aria-label','预览 '+name);
      const art = el('span','','cy-lib-thumb'), pic = el('img');
      pic.loading='lazy';pic.decoding='async';pic.alt='';pic.draggable=false;
      pic.onerror=()=>{pic.remove();art.prepend(el('span','无缩略图'));};
      pic.src=media(item,'thumb');
      const flag=el('span','','cy-lib-type');flag.append(icon(item.kind==='video'?'play':'image'));art.append(pic,flag);
      view.append(art,el('span',name,'cy-lib-name')); view.onclick=()=>preview(item);
      const use=el('button','使用','cy-lib-use'); use.type='button'; use.title='使用 '+name;
      use.setAttribute('aria-label','使用 '+name);use.onclick=()=>pick(item);
      tile.append(view);if(project)tile.append(use);return tile;
    }
    function showItems(items,append) {
      if(!append){grid.replaceChildren();material.scrollTop=0;}
      grid.append(...items.map(card));
      if(!page.length) {
        const empty=el('div','','cy-lib-empty'); empty.append(icon('folder-search'));
        empty.append(el('span',syncing?'正在扫描文件夹…':!sources.length?'连接本地文件夹，浏览视频和图片':search.value||kind.value?'没有匹配素材，试试其他关键词。':'这个文件夹还没有可用素材。'));
        grid.append(empty);
      }
      more.hidden=page.length>=total||!items.length; more.disabled=false;
      icons();
    }
    async function query(append=false, silent=false) {
      const request=++fetching; clearTimeout(timer);more.disabled=true;
      const q=search.value.trim(), offset=append?page.length:0;
      const params=new URLSearchParams({folder,q,kind:kind.value,offset,limit:24});
      for(const tag of tags.children)tag.setAttribute('aria-pressed',String(tag.textContent===q));
      if(!silent&&!append){count.textContent='读取中…';material.inert=true;message();}
      try {
        const result=await api(endpoint+'?'+params);
        if(disposed || fetching!==request)return;
        sources=result.folders;total=result.total;syncing=result.scanning;listSources();
        count.textContent=syncing?'扫描中…':`${total} 项`;
        const active=folder?sources.filter(s=>s.id===folder):sources;
        const errors=active.filter(s=>s.error);
        message(errors.map(s=>s.name+'：'+s.error).join('；'));
        const changed = !silent || !page.length || page.length>total || result.items.some((e,i)=>page[i]?.id!==e.id || page[i]?.folder!==e.folder);
        if(changed){page=append?[...page,...result.items]:result.items;showItems(result.items,append);}
        else {more.disabled=false;more.hidden=page.length>=total;}
        material.inert=false;
        if (syncing) timer=setTimeout(()=>query(false,true),1300);
      } catch(e) {
        if(disposed || request!==fetching)return;
        count.textContent='读取失败';more.disabled=false;refresh.disabled=false;
        if(!silent&&!append){grid.replaceChildren();page=[];more.hidden=true;}
        material.inert=false;message(e.message);
      }
    }
    source.onchange=()=>{folder=source.value;query();};kind.onchange=()=>query();
    search.oninput=()=>{++fetching;material.inert=true;clearTimeout(timer);timer=setTimeout(()=>query(),190);};
    search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();query();}};
    async function change(action, data) {
      if (waiting || disposed) return;
      waiting=true; ++fetching;clearTimeout(timer);listSources();
      try {
        const result=await api(endpoint+'/'+action,data);
        if(disposed)return;
        if(action==='link'||action==='unlink') {
          if(link.open)link.close();
          folder=action==='link'?result.id:'';search.value='';kind.value='';
        }
        await query();
      } catch(e) {
        if(disposed)return;
        material.inert=false;
        if(link.open)link.querySelector('p[role="alert"]').textContent=e.message;
        else message(e.message);
      } finally {
        waiting=false;
        if(!disposed)listSources();
      }
    }
    function addFolder() {
      const path=input('text','例如：D:\\视频素材\\宠物','本地文件夹路径');path.maxLength=2048;
      const error=el('p','','cy-lib-msg is-error'); error.setAttribute('role','alert');
      const top=el('div','','cy-lib-title'),fields=el('div','','cy-lib-fields'),actions=el('div','','cy-lib-actions');
      const browse=button('选择文件夹','folder-open',async()=>{
        if(browse.disabled)return;
        error.textContent='';browse.disabled=true;submit.disabled=true;
        try {
          const result=await api(endpoint+'/pick',{});
          if(!disposed&&link.open&&path.isConnected&&result.path)path.value=result.path;
        } catch(e) {error.textContent='未能打开选择窗口，可直接粘贴文件夹路径。';}
        finally {browse.disabled=false;submit.disabled=!path.value.trim();}
      });
      const submit=button('连接','link',async()=>{
        if(submit.disabled)return;
        error.textContent='';submit.disabled=browse.disabled=path.disabled=true;
        await change('link',{path:path.value.trim()});
        submit.disabled=browse.disabled=path.disabled=false;
      },'primary');
      submit.disabled=true;path.oninput=()=>{submit.disabled=browse.disabled||!path.value.trim();};
      path.onkeydown=e=>{if(e.key==='Enter')submit.click();};
      top.append(el('h2','连接本地文件夹'),tool('关闭','x',()=>link.close()));
      fields.append(path,browse);actions.append(button('取消','x',()=>link.close()),submit);
      link.setAttribute('aria-label','连接本地文件夹');
      link.replaceChildren(top,el('p','包含子文件夹中的图片和视频，单个文件限 300 MB。只把使用的素材复制到工程。','meta'),fields,error,actions);
      link.showModal();icons();path.focus();
    }
    async function pick(item) {
      if(disposed||!project||picking)return;
      picking=true;
      if(detail.open)detail.close();
      if(expanded.open)expanded.close();
      message('正在导入素材…',false);
      root.inert=true;
      try {
        await onPick(item);
        if(!disposed)message();
      } catch(e) {
        if(!disposed){message(e.message);onNotice?.(e.message);}
      } finally {
        picking=false;root.inert=false;
      }
    }
    function preview(item) {
      const video=item.kind==='video';
      const player=el(video?'video':'img','','cy-lib-player');player.src=media(item,'media');
      if(video){player.muted=true;player.playsInline=true;player.controls=true;player.autoplay=true;}
      else player.alt=item.label||item.name;
      const top=el('div','','cy-lib-title');top.append(el('h2',item.label||item.name),tool('关闭预览','x',()=>detail.close()));
      const foot=el('div','','cy-lib-bottom');
      const place=sources.find(f=>f.id===item.folder)?.name;
      const text=el('div','','cy-lib-caption');text.append(el('strong',[place,size(item.size)].filter(Boolean).join(' · ')),el('p',item.relative,'meta'));
      const use=button('使用素材','plus',()=>pick(item),'primary');foot.append(text);if(project)foot.append(use);
      detail.setAttribute('aria-label','预览素材');detail.replaceChildren(top,player,foot);
      player.onerror=()=>{
        if(!player.isConnected)return;
        player.replaceWith(el('p','无法预览，请检查原文件或刷新素材库。','message'));use.disabled=true;
      };
      detail.onclose=()=>{
        player.onerror=null;if(video)player.pause();player.removeAttribute('src');if(video)player.load();
        detail.replaceChildren();
      };
      detail.showModal();icons();
    }
    icons();query();
    return () => {
      disposed=true;clearTimeout(timer);++fetching;
      for (const dialog of [link,detail,expanded]) {
        if(dialog.open)dialog.close();dialog.remove();
      }
      root.remove();
    };
  };
})();
