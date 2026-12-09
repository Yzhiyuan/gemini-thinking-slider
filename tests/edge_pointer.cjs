// Send mouse input to the disposable Edge profile created by edge_regression.py.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function until(read) {
    for(let i=0;i<100;i++) {
        const value=await read(); if(value)return value;
        await wait(50);
    }
    throw Error('Isolated Edge did not reach the expected state');
}
async function run(profile,page) {
    const port=await until(async()=>{
        try { return (await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]; } catch { return null; }
    });
    const tab=await until(async()=>{
        const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
        return tabs.find(t=>t.type==='page' && t.url===page);
    });
    const socket=new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    let seq=0;
    const calls=new Map();
    socket.onmessage=event=>{
        const data=JSON.parse(event.data), request=calls.get(data.id);
        if(!request)return;
        calls.delete(data.id);
        if(data.error)request.reject(Error(data.error.message));else request.resolve(data.result);
    };
    const send=(method,params)=>new Promise((resolve,reject)=>{
        const id=++seq;calls.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));
    });
    async function read(expression) {
        const data=await send('Runtime.evaluate',{expression,returnByValue:true});
        if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description || data.exceptionDetails.text);
        return data.result.value;
    }
    const mouse=(type,x,y,extra={})=>send('Input.dispatchMouseEvent',{type,x,y,...extra});
    async function click(expression) {
        const bounds=await read(expression+'.getBoundingClientRect().toJSON()');
        const x=bounds.x+bounds.width/2, y=bounds.y+bounds.height/2;
        await mouse('mouseMoved',x,y);
        await mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',x,y,{button:'left',buttons:0,clickCount:1});
    }
    try {
        await until(()=>read("document.body?.dataset.entryReady==='true'"));
        await click("ui('.entry')");
        await until(()=>read("document.body?.dataset.pointerReady==='true'"));
        const r=await read("ui('.rail').getBoundingClientRect().toJSON()");
        const before=await read('opens');
        const x=r.x+r.width/2,y=r.y+r.height/2;
        await mouse('mouseMoved',x,y);
        await mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:1});
        for(let i=1;i<=15;i++)await mouse('mouseMoved',x+(r.width/2-10)*i/20,y,{buttons:1});
        const progress=await read("({v:Number(ui('.rail').value),writes,opens,shown:ui('.panel').matches(':popover-open')})");
        assert.ok(progress.v>750 && progress.v<950 && progress.shown,'Thumb follows the pointer between stops: '+JSON.stringify(progress));
        assert.equal(progress.writes,0);assert.equal(progress.opens,before);
        await mouse('mouseMoved',r.right-7,y,{buttons:1});
        await mouse('mouseReleased',r.right-7,y,{button:'left',buttons:0,clickCount:1});
        await read("document.body.dataset.pointerDone='true'");
        await until(()=>read("document.body.dataset.labelReady==='true'"));
        await read('expectOpen=false');
        await click("levelButton('低')");
        const outside=await read('({x:innerWidth-8,y:innerHeight-8})');
        await mouse('mousePressed',outside.x,outside.y,{button:'left',buttons:1,clickCount:1});
        await mouse('mouseReleased',outside.x,outside.y,{button:'left',buttons:0,clickCount:1});
        assert.equal(await read("ui('.panel').matches(':popover-open')"),false);
        await click("ui('.entry')");
        assert.equal(await read("ui('.panel').matches(':popover-open')"),true);
        await read('expectOpen=true');
        await read("document.body.dataset.labelDone='true'");
        console.log('PASS trusted drag at '+progress.v+'/1000 and immediate outside click and reopen after selecting a level');
    } finally {socket.close();}
}
run(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1;});
