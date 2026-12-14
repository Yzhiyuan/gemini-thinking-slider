// ==UserScript==
// @name         Gemini 思考等级滑杆
// @namespace    local.gemini.thinking-slider
// @version      2.2.4
// @description  从同一个入口选择 Gemini 模型和思考等级。
// @match        https://gemini.google.com/*
// @run-at       document-idle
// @noframes
// @grant        none
// @homepageURL  https://github.com/Yzhiyuan/gemini-thinking-slider
// @supportURL   https://github.com/Yzhiyuan/gemini-thinking-slider/issues
// @updateURL    https://raw.githubusercontent.com/Yzhiyuan/gemini-thinking-slider/main/gemini-thinking-slider.user.js
// @downloadURL  https://raw.githubusercontent.com/Yzhiyuan/gemini-thinking-slider/main/gemini-thinking-slider.user.js
// @license      MIT
// ==/UserScript==

(() => {
    'use strict';

    const pickerSelector = 'button[data-test-id="bard-mode-menu-button"]';
    const legacyPickerSelector = '.model-picker-container button:is(.input-area-switch,[aria-haspopup],.mat-mdc-tooltip-trigger,.lm-enabled)';
    const voiceControl = /(?:\b(?:mic|microphone|voice|listen|dictation|read aloud|volume_up|keyboard_voice|graphic_eq)\b|语音|語音|麦克风|麥克風|朗读|朗讀|听写|聽寫)/i;
    const menuSelector = '.cdk-overlay-pane, .cdk-overlay-popover, .mat-mdc-menu-panel, [role="menu"], [role="listbox"], [popover]:popover-open, gem-menu, .submenu-container, thinking-level-picker, [data-test-id="thinking-level-container"], .embedded-thinking-level-container';
    const optionSelector = '[data-test-id="thinking-level-option"], .thinking-level-option';
    const switchSelector = '[data-test-id="thinking-level-toggle"]';
    const legacySelector = 'gem-menu-item, [role="menuitemradio"], [role="radio"], [role="option"], [role="menuitem"], button';
    const sectionSelector = '.thinking-level-header, [data-test-id="thinking-level-header"]';
    const checkSelector = '.selected,[aria-checked="true"],[aria-selected="true"],[aria-pressed="true"],[data-selected="true"],[data-test-id="thinking-level-check"]';
    const disabledSelector = ':disabled,[aria-disabled="true"],[data-disabled="true"],.disabled';
    const iconSelector = 'mat-icon,gem-icon,svg,.google-symbols,.material-icons,.material-symbols-outlined,.dropdown-icon,.cdk-visually-hidden,.mat-mdc-button-touch-target';
    const ranks = ['低', '中', '高'];
    const aliases = [
        ['较低','較低','低级','低級','低','Low'],
        ['中等','中级','中級','中','Medium','Moderate'],
        ['较高','較高','高级','高級','高','High'],
    ];
    const extended = [['标准','標準','Standard'], ['扩展思考','延伸思考','Extended thinking']];
    const fold = text => text.trim().toLowerCase();
    const compact = text => text.replace(/\s+/g, ' ').trim();
    function canonical(text) {
        const i = aliases.findIndex(group => group.some(alias => fold(alias) === fold(text)));
        return i >= 0 ? ranks[i] : text;
    }

    function live(node) {
        if (!node?.isConnected || node.closest('[inert],[hidden],[aria-hidden="true"],gem-menu[data-visible="false"]')) return false;
        const css = getComputedStyle(node);
        if (css.visibility === 'hidden' || css.display === 'none') return false;
        return node.getClientRects().length > 0 || (css.display === 'contents' &&
            [...node.children].some(child => child.getClientRects().length > 0));
    }

    function textWithoutIcons(node) {
        if (!node) return '';
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const words = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            if (!text.parentElement?.closest(iconSelector) && text.textContent.trim()) words.push(text.textContent.trim());
        }
        return compact(words.join(' '));
    }
    function label(row) {
        const title = row.querySelector('.thinking-level-option-title,.thinking-level-title,.label,.mdc-list-item__primary-text,[data-test-id$="-label"]');
        return textWithoutIcons(title) || row.getAttribute('aria-label') || textWithoutIcons(row);
    }
    function locked(row) {
        if (row.closest(disabledSelector) || row.querySelector(disabledSelector)) return true;
        return [...row.querySelectorAll('mat-icon,gem-icon,[data-mat-icon-name],.google-symbols')].some(icon =>
            /^(lock|lock_outline)$/.test(icon.getAttribute('data-mat-icon-name') || icon.getAttribute('fonticonname') || icon.textContent.trim()));
    }
    function checked(row) {
        for(const name of ['aria-checked','aria-selected','aria-pressed']) {
            const flag=row.getAttribute(name);
            if(flag==='true' || flag==='false') return flag==='true';
        }
        if (row.matches(checkSelector) || [...row.querySelectorAll(checkSelector)].some(live)) return true;
        return [...row.querySelectorAll('mat-icon,gem-icon,[data-mat-icon-name],.google-symbols')].some(icon =>
            live(icon) && /^(check|check_circle|done)$/.test(icon.getAttribute('data-mat-icon-name') || icon.getAttribute('fonticonname') || icon.textContent.trim()));
    }

    const headerText = /^(?:(?:thinking|reasoning) (?:level|depth|effort)|(?:思考|思维|思維|推理)(?:等级|等級|级别|級別|程度|深度|强度|強度|水平))(?:\s*[:：·]\s*\S+)?$/i;
    const layerSelector = menuSelector + ',.cdk-overlay-backdrop,.submenu-scrim';
    const knownModel = /\b(Hydrogen|Neon|Carbon|Argon|Ultra|Pro|Flash|Auto)\b/i;
    const modelLabel = /^(?:Gemini\s+)?(?:\d+(?:\.\d+)*\s+)?(?:Hydrogen|Neon|Carbon|Argon|Ultra|Pro|Flash|Auto|自动|自動)$/i;
    const modelActionTitle = /^(?:(?:use|try|switch to)\s+|(?:使用|试用|試用|切换到|切換到)\s*)/i;
    function create(tag, attrs = {}, text = '') {
        const node = document.createElement(tag);
        for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
        node.textContent = text;
        return node;
    }

    // Apply the mask before opening the native picker. Style new portals and their
    // backdrops in their first frame, including CSS/HTML popover exit animations.
    const style = create('style',{id:'gemini-model-slider-style'});
    if (document.getElementById(style.id)) return;
    const mask = 'html[data-gts-reading] :is('+layerSelector+'):not([data-gts-preexisting]),[data-gts-native-layer]';
    style.textContent = mask + '{opacity:0!important;pointer-events:none!important;transition:none!important;animation:none!important}' +
        'html[data-gts-reading] :is('+layerSelector+'):not([data-gts-preexisting]) *,[data-gts-native-layer] *{pointer-events:none!important}' +
        'html[data-gts-reading] [popover]:not([data-gts-preexisting])::backdrop,[data-gts-native-layer]::backdrop{background:transparent!important;pointer-events:none!important}' +
        '[data-gts-origin]{position:absolute!important;inline-size:1px!important;block-size:1px!important;min-width:0!important;clip-path:inset(50%)!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important}';
    document.head.append(style);

    const host = create('span',{id:'gemini-model-slider'});
    const shadow = host.attachShadow({mode:'open'});
    const css = create('style');
    css.textContent = [
        ':host{display:inline-flex;align-items:center;font:13px/1.4 system-ui,sans-serif;color:inherit;--ink:var(--gem-sys-color--primary,light-dark(#514697,#c3b7ff));--soft:light-dark(#ededf4,#42424d);--muted:light-dark(#696974,#bab9c6);}',
        ':host([data-dark]){color-scheme:dark} :host(:not([data-dark])){color-scheme:light} *{box-sizing:border-box} [hidden]{display:none!important}',
        'button{font:inherit;color:inherit;cursor:pointer;border:0;background:none}button:disabled{cursor:default;color:var(--muted);opacity:.6}',
        'button:focus-visible,input:focus-visible{outline:2px solid var(--ink);outline-offset:1px}',
        '.entry{display:inline-flex;align-items:center;gap:7px;padding:5px 10px;border-radius:20px;white-space:nowrap;font-weight:600}.entry:hover,.entry[aria-expanded=true]{background:var(--soft)}',
        '.bars{width:13px;height:12px;background:linear-gradient(var(--ink),var(--ink)) left bottom/3px 5px no-repeat,linear-gradient(var(--ink),var(--ink)) center bottom/3px 8px no-repeat,linear-gradient(var(--ink),var(--ink)) right bottom/3px 11px no-repeat}',
        '.panel{position:fixed;inset:auto;margin:0;width:min(252px,calc(100vw - 16px));overflow:auto;overscroll-behavior:contain;padding:6px;border:1px solid light-dark(#e0e0e8,#50505a);border-radius:18px;background:light-dark(#fff,#292932);color:light-dark(#262631,#f4f3fa);box-shadow:0 5px 22px #16132821;font:inherit;}',
        '.model{display:flex;text-align:start;align-items:center;gap:9px;width:100%;padding:7px 10px;border-radius:9px;min-height:32px}.model:hover:enabled{background:var(--soft)}.mark{width:13px;flex:none;font-size:13px;color:var(--ink)}.detail{display:block;font-size:12px;color:var(--muted)}',
        '.panel[data-loading]{min-height:min(248px,var(--available,85vh))}.panel[data-loading] .models:empty{height:166px;background:repeating-linear-gradient(0deg,transparent 0 27px,var(--soft) 27px 35px,transparent 35px 41px) 18px 0/42% 100% no-repeat}',
        '.levels{border-top:1px solid var(--soft);padding:9px 10px 3px}.head,.labels{display:flex;align-items:center;justify-content:space-between;gap:6px}.head{font-size:12px}.head output{font-size:15px;font-weight:650;color:var(--ink)}',
        '.rail{appearance:none;direction:ltr;display:block;width:100%;margin:2px 0 0;padding:0;height:32px;background:transparent;touch-action:none;cursor:pointer}.rail:disabled{cursor:default}',
        '.rail::-webkit-slider-runnable-track{height:11px;border-radius:10px;background:linear-gradient(to right,var(--ink) var(--pos),var(--soft) var(--pos))}.rail::-webkit-slider-thumb{appearance:none;width:23px;height:23px;margin-top:-6px;border-radius:50%;background:#fff;border:1px solid #20203329;box-shadow:0 1px 4px #12122330}',
        '.labels button{padding:2px 4px;font-size:12px;color:var(--muted)}.labels .active{font-weight:650;color:var(--ink)}.status{margin:6px 10px;font-size:12px;color:var(--muted)}.fallback{color:var(--ink);margin:0 8px 5px;font-size:12px}',
        '@media(forced-colors:active){.rail::-webkit-slider-runnable-track{border:1px solid CanvasText}.rail::-webkit-slider-thumb{border:2px solid Highlight}}'
    ].join('');
    const entry = create('button',{class:'entry',type:'button','aria-haspopup':'dialog','aria-expanded':'false','aria-controls':'picker'});
    const caption = create('span'); entry.append(create('i',{class:'bars','aria-hidden':'true'}),caption);
    const panel = create('section',{class:'panel',id:'picker',popover:'manual',role:'dialog','aria-label':'模型与思考等级'});
    const modelList = create('div',{class:'models','aria-label':'模型'});
    const levelBox = create('div',{class:'levels',hidden:''});
    const head = create('div',{class:'head'});
    const output = create('output');
    head.append(create('span',{},'思考等级'),output);
    const rail = create('input',{class:'rail',type:'range',min:'0',max:'1000',step:'1','aria-label':'思考等级'});
    const labels = create('div',{class:'labels'});
    levelBox.append(head,rail,labels);
    const status = create('div',{class:'status',role:'status',hidden:''});
    const fallback = create('button',{class:'fallback',type:'button',hidden:''},'打开 Gemini 原生菜单');
    panel.append(modelList,levelBox,status,fallback); shadow.append(css,entry,panel);

    let trigger, originalTabIndex, route = location.href, anchorFrame = 0;
    let cache = {models:[], levels:[], model:'', selected:''};
    let captionBehind=null, selectionError='';
    let intent = null, active = null, drag = false, preview = '', levelSignature = '', modelSignature = '';
    let generation = 0, nativeBusy = false, nativeFallback = false, gesture = null;
    const retired = new Set();
    const nativeDismissKeys = new WeakSet();

    // Hidden native picker clicks may play the same UI cues as visible clicks.
    // Cover just the dispatch and its short async tail, never the menu's full
    // discovery timeout. Restore any pre-existing page wrappers exactly.
    const maxCueSeconds=2;
    const restoreAudioMethods=[];
    let quietTimer=0, dispatchingPicker=false;
    function endQuietPeriod() {
        clearTimeout(quietTimer);
        for (const restore of restoreAudioMethods) restore();
        restoreAudioMethods.length=0;
    }
    function wrapDuringPicker(prototype, method, wrap) {
        if (!prototype || typeof prototype[method]!=='function') return;
        const own=Object.getOwnPropertyDescriptor(prototype,method);
        if (own ? !own.configurable : !Object.isExtensible(prototype)) return;
        const wrapped=wrap(prototype[method]);
        Object.defineProperty(prototype,method,{configurable:true,writable:true,value:wrapped});
        restoreAudioMethods.push(()=>{
            if(prototype[method]!==wrapped || !Object.getOwnPropertyDescriptor(prototype,method)?.configurable) return;
            if(own) Object.defineProperty(prototype,method,own);
            else delete prototype[method];
        });
    }
    function quietAudioPlay(play) {
        return function (...args) {
            // Let active playback, player controls and live streams pass through.
            if (!this.paused || this.muted || this.controls || this.loop || this.srcObject ||
                this.duration>maxCueSeconds) return play.apply(this,args);
            const events=new AbortController();
            const restore=()=>{
                if(events.signal.aborted) return;
                events.abort();
                this.muted=false;
            };
            for (const name of ['ended','pause','error','emptied','abort']) {
                this.addEventListener(name,restore,{signal:events.signal});
            }
            // A newly created Audio object often has no duration until loaded.
            this.addEventListener('durationchange',()=>{
                if(this.duration>maxCueSeconds) restore();
            },{signal:events.signal});
            this.muted=true;
            try {
                const result=play.apply(this,args);
                result?.catch(restore);
                return result;
            } catch(error) {
                restore();
                throw error;
            }
        };
    }
    function pickerAction(dispatch) {
        clearTimeout(quietTimer);
        if (!restoreAudioMethods.length) {
            wrapDuringPicker(window.HTMLAudioElement?.prototype,'play',quietAudioPlay);
            wrapDuringPicker(window.AudioBufferSourceNode?.prototype,'start',start=>function (...args) {
                if (!this.loop && this.buffer?.duration<=maxCueSeconds && this.context instanceof AudioContext) {
                    // Keep the source's normal one-shot lifecycle and ended event.
                    return start.call(this,args[0],args[1],0);
                }
                return start.apply(this,args);
            });
            // Oscillators have no duration metadata. Only silence a tone started
            // directly by the synthetic handler, never an unrelated later one.
            wrapDuringPicker(window.OscillatorNode?.prototype,'start',start=>function (...args) {
                if (dispatchingPicker && this.context instanceof AudioContext) this.disconnect();
                return start.apply(this,args);
            });
        }
        quietTimer=setTimeout(endQuietPeriod,250);
        dispatchingPicker=true;
        try { dispatch(); } finally { dispatchingPicker=false; }
    }
    function leavePicker(event) {
        if (event.isTrusted && restoreAudioMethods.length && !event.composedPath().includes(host)) endQuietPeriod();
    }
    window.addEventListener('pointerdown',leavePicker,true);
    window.addEventListener('keydown',leavePicker,true);
    window.addEventListener('pagehide',endQuietPeriod);

    function isVoiceControl(button) {
        const icon=button.querySelector('mat-icon,gem-icon,[data-mat-icon-name],.google-symbols');
        return [button.getAttribute('aria-label'),button.title,button.getAttribute('data-test-id'),
            icon?.textContent,icon?.getAttribute('data-mat-icon-name'),icon?.getAttribute('fonticonname')]
            .some(text=>text && voiceControl.test(text));
    }
    function canPaint(el) {
        if(!el.isConnected)return false;
        const css=getComputedStyle(el);
        return css.display!=='none' && css.visibility!=='hidden' &&
            (el.getClientRects().length>0 || (css.display==='contents' && [...el.children].some(child=>child.getClientRects().length)));
    }
    function releaseClosedLayers() {
        for (const el of retired) {
            if (!canPaint(el)) {
                el.removeAttribute('data-gts-native-layer');
                retired.delete(el);
            }
        }
    }
    const isOpen = () => panel.matches(':popover-open');
    const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
    const selectedModel = () => intent?.type==='model' ? intent.name : nativeState().model;
    function nativeState() {
        const raw = textWithoutIcons(trigger) || trigger?.getAttribute('aria-label') || '';
        const names = [...new Set([...aliases.flat(),...extended.flat(),...cache.levels.map(x=>x.name)])].sort((a,b)=>b.length-a.length);
        for (const name of names) {
            if (!fold(raw).endsWith(fold(name))) continue;
            const prefix = raw.slice(0,-name.length);
            if (!prefix || (/[a-z]$/i.test(prefix) && /^[a-z]/i.test(name))) continue;
            const model = compact(prefix.replace(/[\s·|:：–-]+$/,''));
            if (model) return {model,level:canonical(name)};
        }
        return {model:raw,level:''};
    }
    const modelKey = name => /^(自动|自動)$/i.test(name) ? 'auto' : (name.match(knownModel)?.[1] || name).toLowerCase();
    const sameModel = (a,b) => !!a && !!b && modelKey(a)===modelKey(b);
    function confirmedLevel(actual) {
        if (captionBehind) {
            if (sameModel(captionBehind.model,actual.model) && actual.level===captionBehind.old) return captionBehind.checked;
            captionBehind=null;
        }
        return actual.level || (sameModel(cache.model,actual.model) ? cache.selected : '');
    }
    function paintRail(name, snap) {
        const i = cache.levels.findIndex(row=>row.name===name);
        if (snap) rail.value = String(i>=0 && cache.levels.length>1 ? 1000*i/(cache.levels.length-1) : 0);
        rail.style.setProperty('--pos',Number(rail.value)/10+'%');
        if (output.textContent===(name || '—')) return;
        output.textContent=name || '—'; rail.setAttribute('aria-valuetext',name || '尚未确认');
        for (const btn of labels.children) btn.classList.toggle('active',btn.dataset.name===name);
    }
    function paint() {
        const actual=nativeState();
        const model = intent?.type==='model' ? intent.name : actual.model;
        const compatible=sameModel(cache.model,model);
        const level = (drag && preview) || (intent?.type==='level' && sameModel(intent.model,model) ? intent.name : '') ||
            (sameModel(model,actual.model) ? confirmedLevel(actual) : '');
        const name=(model || '选择模型') + (level ? ' · '+level : '');
        if (caption.textContent!==name) caption.textContent=name;
        if (!isOpen()) return;
        for (const btn of modelList.children) {
            const selected=sameModel(btn.dataset.name,model);
            if (btn.getAttribute('aria-pressed')!==String(selected)) {
                btn.setAttribute('aria-pressed',String(selected));
                btn.firstChild.textContent=btn.disabled?'⌑':selected?'✓':'';
            }
        }
        if (!drag && compatible) paintRail(level,true);
        const disabled=!compatible || cache.levels.length<2;
        if(rail.disabled!==disabled) rail.disabled=disabled;
        for (const b of labels.children) b.disabled=!compatible;
    }
    function render() {
        const ms=JSON.stringify(cache.models);
        if (ms!==modelSignature) {
            modelSignature=ms;
            modelList.replaceChildren(...cache.models.map(row=>{
                const btn=create('button',{class:'model',type:'button','data-name':row.name});
                const description=create('span',{},row.title);
                if (row.detail) description.append(create('span',{class:'detail'},row.detail));
                btn.append(create('span',{class:'mark','aria-hidden':'true'}),description);
                btn.disabled=row.disabled;
                btn.onclick=()=>choose('model',row.name);
                return btn;
            }));
        }
        const ls=JSON.stringify(cache.levels);
        if (ls!==levelSignature) {
            levelSignature=ls;
            labels.replaceChildren(...cache.levels.map(row=>{
                const btn=create('button',{type:'button','data-name':row.name},row.name);
                btn.onclick=()=>choose('level',row.name);
                return btn;
            }));
            output.textContent='';
        }
        levelBox.hidden=!cache.levels.length;
        panel.toggleAttribute('data-loading',!cache.models.length && !cache.levels.length && fallback.hidden);
        paint();
    }
    function message(text='',showFallback=false) {
        status.textContent=text; status.hidden=!text; fallback.hidden=!showFallback;
        if(showFallback) panel.removeAttribute('data-loading');
    }
    function position() {
        if (!isOpen()) return;
        const rect=entry.getBoundingClientRect(), width=panel.offsetWidth;
        panel.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.right-width))+'px';
        const above=rect.top-12, below=innerHeight-rect.bottom-12;
        const up=above>=330 || above>below;
        panel.style.top=up?'auto':Math.min(innerHeight-8,rect.bottom+6)+'px';
        panel.style.bottom=up?Math.max(0,innerHeight-rect.top+6)+'px':'auto';
        panel.style.maxHeight=Math.max(40,up?above:below)+'px';
        panel.style.setProperty('--available',panel.style.maxHeight);
    }

    const rowAction = row=>row.matches('button,input,[role="switch"],gem-menu-item')?row:row.querySelector('button:not(:disabled)') || row;
    function inspect(roots,accepts=()=>true) {
        const all=selector=>[...new Set(roots.flatMap(root=>[...(root.matches(selector)?[root]:[]),...root.querySelectorAll(selector)]))].filter(node=>accepts(node) && live(node));
        const marked=all(optionSelector);
        const rows=all(legacySelector).filter(el=>!el.parentElement?.closest('gem-menu-item') || el.matches('gem-menu-item'));
        const levelRows=marked.length ? marked : rows.filter(r=>ranks.includes(canonical(label(r))));
        let levels=levelRows.map(r=>({name:canonical(label(r)),action:rowAction(r),selected:checked(r),disabled:locked(r)}));
        const toggle=all(switchSelector)[0];
        if (!levels.length && toggle) {
            const control=toggle.matches('[role="switch"],input[type="checkbox"]')?toggle:toggle.querySelector('[role="switch"],input[type="checkbox"]');
            const on=control?.getAttribute('aria-checked') ?? (control?.type==='checkbox'?String(control.checked):'');
            if (on==='true'||on==='false') levels=['标准','扩展思考'].map((name,i)=>({name,selected:(on==='true')===!!i,action:control,disabled:locked(toggle)}));
        }
        levels=levels.filter((r,i,a)=>r.name && a.findIndex(x=>x.name===r.name)===i);
        if (levels.every(r=>ranks.includes(r.name))) levels.sort((a,b)=>ranks.indexOf(a.name)-ranks.indexOf(b.name));
        const header=all(sectionSelector)[0] || rows.find(r=>headerText.test(label(r)));
        const candidates=[];
        let modelAction=false;
        for (const row of rows) {
            if (row===header || row.closest(optionSelector+','+switchSelector+',.submenu-container') || levels.some(l=>l.action===rowAction(row))) continue;
            const title=compact(label(row));
            if (modelActionTitle.test(title) && knownModel.test(title)) {modelAction=true;continue;}
            const detailNode=row.querySelector('.sub-label,.sublabel,.subLabel,.subtext,.model-description,.mode-desc,.mode-description');
            const raw=textWithoutIcons(row);
            const detail=textWithoutIcons(detailNode) || (raw.startsWith(title)?compact(raw.slice(title.length)):'');
            const known=(detail || '').match(knownModel) || title.match(knownModel) || raw.match(knownModel);
            const auto=/^(自动|自動|auto)(?:$|\s)/i.test(title);
            const semantic=row.matches('.model-option,[data-test-id*="model-option"],[data-test-id*="mode-option"],[data-test-id*="bard-mode-option"]');
            const structured=semantic || (detailNode && (modelLabel.test(detail) || modelLabel.test(title)));
            const describedItem=detailNode && row.matches('gem-menu-item,[role="option"],[role="menuitemradio"]');
            if (!title || (!structured && !describedItem && !modelLabel.test(title))) continue;
            const name=auto?(title==='自動'?'自動':title.startsWith('自动')?'自动':'Auto'):(known?.[1] || detail || title);
            candidates.push({name,title,detail,disabled:locked(row),action:rowAction(row),structured,menu:row.closest(menuSelector)});
        }
        // Legacy pickers can consist of plain buttons. A lone name in an
        // unrelated overlay is insufficient evidence of a model catalogue.
        const models=[];
        for (const row of candidates) {
            if (!row.structured && !candidates.some(other=>other.menu===row.menu && !sameModel(other.name,row.name)) &&
                !trigger?.getAttribute('aria-controls')?.split(/\s+/).some(id=>id && document.getElementById(id)?.contains(row.action))) continue;
            if (!models.some(other=>sameModel(other.name,row.name))) models.push(row);
        }
        return {models,levels,header,modelAction};
    }

    async function until(read, signal, ms=1100) {
        const end=performance.now()+ms;
        do {
            signal.throwIfAborted();
            const value=read(); if(value) return value;
            await sleep(20);
        } while(performance.now()<end);
        signal.throwIfAborted(); return null;
    }
    // Only the adapter touches Gemini's menu. The visible panel, focus and slider
    // continue to exist if Gemini detaches every native row on a selection.
    async function nativeMenu(signal, kind, visit, wanted='', confirmed=null) {
        signal.throwIfAborted();
        const origin=trigger;
        if (!origin?.isConnected || isVoiceControl(origin)) throw Error('请重新打开模型选择器。');
        releaseClosedLayers();
        const wasOpen=origin.getAttribute('aria-expanded')==='true' || origin.matches('.pressed') || !!origin.querySelector('.dropdown-icon.open');
        const initial=[...document.querySelectorAll(layerSelector)].filter(canPaint);
        const controlled=()=>(origin.getAttribute('aria-controls') || '').trim().split(/\s+/).map(id=>id && document.getElementById(id)).filter(Boolean);
        const associated=wasOpen ? initial.filter(el=>{
            if(controlled().some(owner=>owner===el || owner.contains(el) || el.contains(owner)))return true;
            if(!live(el) || !el.matches(menuSelector))return false;
            const menu=inspect([el]);
            return menu.levels.length || menu.header || menu.models.length;
        }) : [];
        const before=new Set(initial.filter(el=>!retired.has(el) && !associated.some(owner=>owner.contains(el))));
        const exiting=new Map();
        if(!wasOpen) for(const el of retired) if(live(el)) exiting.set(el,el.querySelector(legacySelector));
        for(const el of before) el.setAttribute('data-gts-preexisting','');
        const owned=new Set();
        const root=document.documentElement;
        const focus=shadow.activeElement;
        nativeBusy=true; root.setAttribute('data-gts-reading','');
        function layers() {
            const owners=controlled();
            return [...document.querySelectorAll(layerSelector)].filter(el=>{
                const belongs=owners.some(owner=>owner===el || owner.contains(el));
                if(!belongs && exiting.has(el) && exiting.get(el)===el.querySelector(legacySelector)) return false;
                return !before.has(el) || belongs;
            });
        }
        function read() {
            const menus=layers().filter(el=>live(el) && el.matches(menuSelector));
            const set=new Set(menus);
            return inspect(menus.filter(el=>{
                for(let p=el.parentElement;p;p=p.parentElement) if(set.has(p)) return false;
                return true;
            }),node=>set.has(node.closest(menuSelector)));
        }
        let lastData, readAt=0;
        const observer=new MutationObserver(()=>{lastData=null;});
        // Rendered text, checked attributes and replaced portals invalidate the
        // snapshot. The occasional rescan also catches CSS-only transitions.
        observer.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
        let collected=[], section=null, clicked=false, sectionTime=0, triedHover=false;
        let signature='', stableSince=0;
        try {
            if (!wasOpen) pickerAction(()=>origin.click());
            const snapshot=await until(()=>{
                const now=performance.now();
                if(!lastData || now-readAt>=160){lastData=read();readAt=now;}
                const data=lastData;
                if (data.models.length) collected=data.models;
                if (confirmed?.()) return data;
                const list=kind==='model' ? data.models : data.levels;
                const row=list.find(r=>r.name===wanted);
                if (wanted && row?.action.isConnected && !row.disabled && (!confirmed || row.selected)) {
                    return {...data,models:collected};
                }
                if (!wanted) {
                    const key=JSON.stringify([data.models.map(r=>r.name),!!data.header,data.levels.map(r=>[r.name,r.disabled,r.selected])]);
                    if(key!==signature){signature=key;stableSince=performance.now();}
                    const stable=now-stableSince;
                    if (data.levels.length) {
                        const mayBePartial=data.levels.length===1 || (sameModel(cache.model,nativeState().model) && data.levels.length<cache.levels.length);
                        if(stable >= (mayBePartial ? 450 : 60)) return {...data,models:collected};
                    } else if (!data.header && !section && stable>=120) {
                        if (kind==='read' && data.models.length && !nativeState().level) return data;
                        if (!data.models.length && data.modelAction) return data;
                    }
                }
                if (data.header && section!==data.header) {
                    section=data.header;
                    sectionTime=performance.now(); triedHover=false;
                    if (section.getAttribute('aria-expanded')!=='true') {
                        pickerAction(()=>section.click());
                    }
                } else if (section && !triedHover && !section.matches(sectionSelector) &&
                    !data.levels.length && performance.now()-sectionTime>100) {
                    triedHover=true;
                    pickerAction(()=>{
                        section.dispatchEvent(new MouseEvent('mouseenter'));
                        section.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
                    });
                } else if (collected.length && !section && /^(auto|自动|自動)$/i.test(nativeState().model)) return {...data,models:collected};
                return null;
            },signal,kind==='confirm' ? 260 : kind==='confirm-late' ? 890 : 1600);
            const data=snapshot || {...read(),models:collected};
            signal.throwIfAborted();
            if (!wanted && !data.levels.length && !data.models.length) {
                if(data.modelAction && cache.models.length) return;
                throw Error('当前页面的模型菜单未能读取。');
            }
            return visit(data, action=>{
                if (isVoiceControl(action)) throw Error('无法识别当前选项，请重新打开模型菜单。');
                clicked=true;
                pickerAction(()=>action.click());
            });
        } finally {
            observer.disconnect();
            // Let Angular settle the click before deciding whether to dismiss it.
            await sleep(0);
            let handoff=false;
            function maskPickerLayers() {
                const current=layers().filter(canPaint);
                // A model click can open a separate native confirmation. Leave
                // that prompt and its backdrop to the user, including reused panes.
                if (clicked && kind==='model' && current.some(el=>{
                    if (!el.matches(menuSelector) || !live(el)) return false;
                    const menu=inspect([el]);
                    return menu.modelAction && !menu.models.length && !menu.levels.length && !menu.header;
                })) handoff=true;
                for (const el of current) {
                    if (handoff) {
                        el.removeAttribute('data-gts-native-layer');retired.delete(el);owned.delete(el);
                    } else {
                        el.setAttribute('data-gts-native-layer','');owned.add(el);
                    }
                }
                return current;
            }
            const current=maskPickerLayers();
            const expanded=origin.getAttribute('aria-expanded');
            const hasMenu=current.some(el=>el.matches(menuSelector) && el.querySelector(legacySelector));
            const backdrop=current.find(el=>el.matches('.cdk-overlay-backdrop') && !el.classList.contains('cdk-overlay-backdrop-noop'));
            if(!handoff && origin.isConnected && (expanded==='true' || (expanded!== 'false' && hasMenu))) {
                if(backdrop) pickerAction(()=>backdrop.click());
                else if(!clicked && !isVoiceControl(origin)) pickerAction(()=>origin.click());
                else {
                    const target=current.find(el=>el.matches('gem-menu,[role="menu"],.mat-mdc-menu-panel')) || current[0];
                    if(target) {
                        const escape=new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true});
                        nativeDismissKeys.add(escape); pickerAction(()=>target.dispatchEvent(escape));
                    }
                }
            }
            // A leaving CDK portal can outlive the click by several frames.
            // Never release its mask on a guessed animation deadline.
            await sleep(20);
            maskPickerLayers();
            root.removeAttribute('data-gts-reading');
            for(const el of before) el.removeAttribute('data-gts-preexisting');
            for(const el of owned) retired.add(el);
            releaseClosedLayers();
            nativeBusy=false;
            if(handoff && intent?.type==='model' && intent.name===wanted) {
                intent.nativeConfirmation=true;
                dismiss();
            }
            if(isOpen() && focus?.isConnected && !shadow.activeElement) focus.focus({preventScroll:true});
        }
    }

    function applySnapshot(data) {
        const actual=nativeState();
        if (data.models.length) cache.models=data.models.map(({name,title,detail,disabled})=>({name,title,detail,disabled}));
        const marked=data.levels.filter(r=>r.selected);
        const selected=marked.length===1 ? marked[0].name : '';
        cache.model=actual.model;
        cache.levels=data.levels.filter(r=>!r.disabled).map(({name})=>({name}));
        cache.selected=selected || actual.level;
        captionBehind=selected && actual.level && actual.level!==selected
            ? {model:actual.model,old:actual.level,checked:selected} : null;
        render();
        return selected;
    }
    const checkedEmptyModels=new Set();
    let lateLevelTimer=0;
    async function refresh(signal, kind='read') {
        return nativeMenu(signal,kind,data=>{
            signal.throwIfAborted();
            const selected=applySnapshot(data);
            const model=cache.model, key=modelKey(model);
            if (data.levels.length) checkedEmptyModels.delete(key);
            else if (kind==='late-levels') checkedEmptyModels.add(key);
            else if (isOpen() && !intent && data.models.length && !data.header && key!=='auto' && !checkedEmptyModels.has(key)) {
                // Some pickers attach the entire levels section late, even
                // without a level in the caption. Check once after interaction settles.
                clearTimeout(lateLevelTimer);
                lateLevelTimer=setTimeout(()=>{
                    if(isOpen() && !active && !intent && sameModel(model,nativeState().model)) {
                        needsRead='late-levels';run();
                    }
                },500);
            }
            return selected;
        });
    }
    function matchesContext(change) {
        return route===location.href && (change.type==='model' || sameModel(change.model,nativeState().model));
    }
    async function apply(change,signal) {
        if (!matchesContext(change)) return;
        if (!change.dispatched) {
            // A closing overlay or a partially rendered submenu may have no target
            // yet. One fresh lookup is safe only while nothing has been clicked.
            for (let attempt=0;attempt<2;attempt++) {
                const result=await nativeMenu(signal,change.type,(data,click)=>{
                    if (intent!==change || !matchesContext(change)) return 'superseded';
                    const list=change.type==='model'?data.models:data.levels;
                    const row=list.find(r=>r.name===change.name && r.action.isConnected);
                    if (!row) {
                        if (!attempt) return 'missing';
                        if(data.levels.length || change.type==='model') applySnapshot(data);
                        throw Error(list.length ? '原生菜单这次没有列出「'+change.name+'」，未提交切换。'
                            : '原生菜单尚未加载出选项，未提交切换。');
                    }
                    if (row.disabled || locked(row.action)) {
                        applySnapshot(data);
                        throw Error('Gemini 已禁用「'+change.name+'」，未提交切换。');
                    }
                    if (change.type==='level' && row.selected) {
                        applySnapshot(data);
                        return 'already';
                    }
                    change.before=nativeState().level;
                    change.dispatched=true;
                    click(row.action);
                    return 'sent';
                },change.name);
                if (result==='already' || result==='superseded') return;
                if (result==='sent') break;
                signal.throwIfAborted();
            }
        }
        signal.throwIfAborted();
        if (!matchesContext(change)) return;
        if (change.type==='model') {
            if (change.nativeConfirmation) return;
            const matches=()=>sameModel(nativeState().model,change.name);
            if (!await until(matches,signal,1200)) throw Error('Gemini 未确认这次模型切换，已显示当前选择。');
            if (!sameModel(cache.model,change.name)) {
                cache.model=change.name;cache.levels=[];cache.selected='';captionBehind=null;
                render();
            }
            // The model is already confirmed. Fetch its levels as a passive
            // read, so the next user action can take priority or close the UI.
            needsRead=isOpen() ? 'read' : null;
            return;
        }

        // A changed native caption is a fast acknowledgement. An unchanged
        // caption can lag the checked item, especially on an immediate reopen.
        const captionConfirmed=()=>matchesContext(change) && change.before!==change.name && nativeState().level===change.name;
        await until(()=>captionConfirmed() || intent!==change,signal,260);
        if (captionConfirmed()) {
            captionBehind=null;cache.selected=change.name;
            return;
        }
        const confirmSelection=data=>{
            if (!captionConfirmed()) return applySnapshot(data);
            captionBehind=null;cache.selected=change.name;
            return change.name;
        };
        for (const kind of ['confirm','confirm-late']) {
            const selected=await nativeMenu(signal,kind,confirmSelection,change.name,captionConfirmed);
            if (selected===change.name || captionConfirmed()) return;
            if (!matchesContext(change)) return;
        }
        // Some menus render a fixed snapshot taken when they opened. Read a
        // fresh one before reporting a failure; never repeat an issued write.
        if (!matchesContext(change)) return;
        const latest=await refresh(signal);
        if (latest!==change.name && !captionConfirmed()) throw Error('Gemini 未确认这次切换，已显示当前选择。');
    }
    let needsRead=null, activeChange=null;
    const hasWork=()=>!!trigger && (!!intent || (isOpen() && needsRead));
    async function run() {
        if(active || !hasWork()) return;
        const task=new AbortController(), session=generation; active=task;
        try{
            while(session===generation && hasWork() && !task.signal.aborted) {
                const change=intent;
                activeChange=change;
                try {
                    if(change) await apply(change,task.signal);
                    else {
                        const kind=needsRead;
                        needsRead=null;
                        await refresh(task.signal,kind);
                    }
                    if(!task.signal.aborted && (!intent || intent===change) && !selectionError) message('',!cache.models.length);
                } catch(error) {
                    if(!task.signal.aborted && (!intent || intent===change)) {
                        if(change) selectionError=error.message;
                        message(error.message,true);
                    }
                }
                if(task.signal.aborted || session!==generation) break;
                if(intent===change) intent=null;
                paint();
            }
        } finally {
            if(active===task) {active=null;activeChange=null;}
            if(hasWork()) setTimeout(run,0);
        }
    }
    function choose(type,name) {
        if(!isOpen() || !name) return;
        if(intent?.type===type && intent.name===name) return;
        if(type==='model' && sameModel(selectedModel(),name)) return;
        if(type==='level' && !intent && confirmedLevel(nativeState())===name) {paint();return;}
        selectionError='';message(); drag=false; preview='';
        clearTimeout(lateLevelTimer);
        intent={type,name,model:nativeState().model};
        // Unsent work can be dropped. A sent level belongs to its original
        // model; its acknowledgement need not hold up a switch away. Keep two
        // writes to the same model's levels ordered through acknowledgement.
        if(active && (!activeChange?.dispatched || (activeChange.type==='level' && type==='model'))) active.abort();
        paint();
        // The browser light-dismisses auto popovers at the end of a trusted
        // pointerup. Opening Gemini's picker inside that same event loses it.
        // Finish the physical click before starting the hidden native action.
        setTimeout(run,0);
    }
    function dismiss(restore=false) {
        releasePointer();
        clearTimeout(lateLevelTimer);
        needsRead=null;drag=false;preview='';
        // Dismissing the UI cancels a speculative read, never a user selection.
        if(!intent) active?.abort();
        if(isOpen()) panel.hidePopover();
        entry.setAttribute('aria-expanded','false'); paint();
        if(restore && host.isConnected) entry.focus({preventScroll:true});
    }
    function show() {
        if(!trigger || nativeFallback) return;
        if(!sameModel(cache.model,nativeState().model)){cache.levels=[];cache.selected='';}
        panel.showPopover(); entry.setAttribute('aria-expanded','true');
        render(); message(selectionError || (cache.models.length || cache.levels.length?'':'正在读取模型…'),!!selectionError); position();
        entry.focus({preventScroll:true});
        needsRead=intent ? null : 'read'; setTimeout(run,0);
    }
    entry.onclick=()=>isOpen()?dismiss(true):show();
    const rangeIndex=()=>Math.round(Number(rail.value)/1000*Math.max(0,cache.levels.length-1));
    function previewRange() {
        const name=cache.levels[rangeIndex()]?.name; if(!name)return;
        drag=true; paintRail(name,false);
        if(preview!==name){preview=name;paint();}
    }
    function commitRange() {
        const name=cache.levels[rangeIndex()]?.name;
        drag=false;preview='';choose('level',name);paint();
    }
    function releasePointer() {
        const pointer=gesture;gesture=null;
        if(pointer && rail.hasPointerCapture(pointer.id)) rail.releasePointerCapture(pointer.id);
    }
    function moveThumb(e) {
        const fraction=Math.max(0,Math.min(1,(e.clientX-gesture.left)/gesture.width));
        rail.value=String(Math.round(fraction*1000));
        previewRange();
    }
    rail.onpointerdown=e=>{
        if(rail.disabled || gesture || !e.isPrimary || e.button!==0)return;
        e.preventDefault();
        const box=rail.getBoundingClientRect(), radius=11.5;
        gesture={id:e.pointerId,left:box.left+radius,width:Math.max(1,box.width-2*radius)};
        rail.focus({preventScroll:true});rail.setPointerCapture(e.pointerId);moveThumb(e);
    };
    rail.onpointermove=e=>{if(gesture?.id===e.pointerId)moveThumb(e);};
    rail.onpointerup=e=>{
        if(gesture?.id!==e.pointerId)return;
        moveThumb(e);releasePointer();commitRange();
    };
    function cancelGesture(){releasePointer();drag=false;preview='';paint();}
    rail.onpointercancel=cancelGesture;
    rail.onlostpointercapture=e=>{if(gesture?.id===e.pointerId)cancelGesture();};
    // Assistive technologies can change a native range without pointer events.
    rail.oninput=()=>{if(!gesture)previewRange();};
    rail.onchange=()=>{if(!gesture)commitRange();};
    rail.onkeydown=e=>{
        const i=cache.levels.findIndex(r=>r.name===output.textContent);
        const steps={ArrowLeft:i-1,ArrowDown:i-1,ArrowRight:i+1,ArrowUp:i+1,Home:0,End:cache.levels.length-1};
        if(!(e.key in steps)) return;
        e.preventDefault();e.stopPropagation();
        choose('level',cache.levels[Math.max(0,Math.min(cache.levels.length-1,steps[e.key]))]?.name);
    };
    fallback.onclick=async()=>{
        dismiss();nativeFallback=true;
        while(active || intent || nativeBusy) await sleep(20);
        for(const node of document.querySelectorAll('[data-gts-native-layer]'))node.removeAttribute('data-gts-native-layer');
        retired.clear();
        nativeFallback=false;
        if(trigger && !isVoiceControl(trigger)) trigger.click();
    };
    document.addEventListener('pointerdown',e=>{
        if(isOpen() && !e.composedPath().includes(host)) dismiss();
    },true);
    document.addEventListener('keydown',e=>{
        if(isOpen() && e.key==='Escape' && !nativeDismissKeys.has(e)){e.preventDefault();e.stopImmediatePropagation();dismiss(true);}
    },true);
    shadow.addEventListener('click',e=>e.stopPropagation());
    window.addEventListener('resize',position); window.addEventListener('scroll',position,true);
    const titleObserver=new MutationObserver(paint);
    function bind() {
        anchorFrame=0;
        const next=trigger?.isConnected && live(trigger.parentElement) ? trigger :
            [...document.querySelectorAll(pickerSelector)].find(live) ||
            [...document.querySelectorAll(legacyPickerSelector)].find(el=>live(el) && !isVoiceControl(el) &&
                !modelActionTitle.test(el.getAttribute('aria-label') || textWithoutIcons(el)) &&
                (el.matches('.input-area-switch,[aria-haspopup="menu"],[aria-haspopup="listbox"]') ||
                    knownModel.test(textWithoutIcons(el) || el.getAttribute('aria-label') || '')));
        if(next===trigger && route===location.href && host.isConnected)return;
        const previousRoute=route===location.href;
        const outstanding=previousRoute ? intent : null;
        ++generation;active?.abort();intent=null;selectionError='';captionBehind=null;
        checkedEmptyModels.clear();
        dismiss();titleObserver.disconnect();
        if(trigger) {
            trigger.removeAttribute('data-gts-origin');
            if(originalTabIndex===null) trigger.removeAttribute('tabindex'); else trigger.setAttribute('tabindex',originalTabIndex);
        }
        host.remove();trigger=next;route=location.href;cache={models:[],levels:[],model:'',selected:''};
        intent=outstanding;
        if(!trigger)return;
        originalTabIndex=trigger.getAttribute('tabindex');
        trigger.before(host);trigger.setAttribute('data-gts-origin','');trigger.tabIndex=-1;
        const theme=trigger.closest('.dark-theme,.light-theme');
        host.toggleAttribute('data-dark',theme?theme.classList.contains('dark-theme'):matchMedia('(prefers-color-scheme: dark)').matches);
        titleObserver.observe(trigger,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['aria-label','title']});
        paint();
        if(intent) setTimeout(run,0);
    }
    function scheduleBind(){if(!anchorFrame)anchorFrame=requestAnimationFrame(bind);}
    new MutationObserver(()=>{
        if(retired.size && !nativeBusy) releaseClosedLayers();
        if(!trigger?.isConnected || !host.isConnected || route!==location.href) scheduleBind();
    }).observe(document.body,{childList:true,subtree:true});
    window.addEventListener('popstate',scheduleBind);
    bind();
})();
