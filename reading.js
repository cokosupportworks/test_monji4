/* Reading support is separate from handwriting evaluation and never edits ink. */
(function(root){
 'use strict';
 const split=value=>(root.MonjiText?.split||Array.from)(value);
 const clone=value=>JSON.parse(JSON.stringify(value));
 const hira=value=>String(value).normalize('NFC').replace(/[ァ-ヶ]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0x60));
 const BASIC='あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゔ';
 const error=message=>{throw new Error(message);};
 const plain=(value,max=120)=>{if(typeof value!=='string'||value.length>max)error('読みの文字数を確認してください。');return value.normalize('NFC').trim();};
 function clip(value){if(value==null||value==='')return '';if(typeof value!=='string'||value.length>2800000||!/^data:audio\/(?:mpeg|mp3|mp4|m4a|x-m4a|wav|wave|x-wav|aac|ogg|webm);base64,[A-Za-z0-9+/]+=*$/.test(value))error('音声ファイルの形式または大きさを確認してください。');return value;}
 function autoProfile(word){
  const chars=split(word),units=[];
  for(const char of chars){const h=hira(char);
   if('ゃゅょぁぃぅぇぉゎ'.includes(h)&&units.length&&BASIC.includes(hira(units.at(-1).text).at(-1))){units.at(-1).text+=char;units.at(-1).reading+=h;continue;}
   units.push({text:char,reading:BASIC.includes(h)?h:'',other:'',audio:''});
  }
  return {word,reading:/^[ぁ-ゖァ-ヶー、。]+$/u.test(word)?hira(word):'',audio:'',units};
 }
 function normalizeProfile(raw){
  if(!raw||typeof raw!=='object')error('読みの登録内容が正しくありません。');
  const word=plain(raw.word,80);if(!word||/\s/u.test(word)||split(word).length>20)error('お題は空白なしの20文字以内にしてください。');
  const reading=plain(raw.reading);if(!reading&&!raw.audio)error('お題全体の読み、または音声を登録してください。');
  if(!Array.isArray(raw.units)||!raw.units.length||raw.units.length>20)error('音の区切りを確認してください。');
  const units=raw.units.map(unit=>{
   const text=plain(unit.text,80),reading=plain(unit.reading),other=plain(unit.other||'',12),audio=clip(unit.audio);
   if(!text)error('音の区切りを空欄にしないでください。');
   if(other&&(other===text||!autoProfile(other).reading||autoProfile(other).units.some(u=>!u.reading)||hira(other)===hira(reading)))error('もう一方の選択肢には、異なる音のかなを入れてください。');
   return {text,reading,other,audio};
  });
  if(units.map(u=>u.text).join('')!==word)error('区切った文字をつなぐと、お題と同じになるようにしてください。');
  return {word,reading,audio:clip(raw.audio),units,updatedAt:typeof raw.updatedAt==='string'?raw.updatedAt:new Date().toISOString()};
 }
 function normalizeAttempt(raw){
  if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||raw.id.length>160||!Number.isFinite(Date.parse(raw.date)))error('読みの記録が正しくありません。');
  const word=plain(raw.word,80),target=plain(raw.target,80),reading=plain(raw.reading),other=plain(raw.other,12);
  if(!word||!target||!other||typeof raw.correct!=='boolean'||typeof raw.hint!=='boolean'||typeof raw.adultHelp!=='boolean'||!Array.isArray(raw.answers)||raw.answers.length>50||raw.answers.some(a=>typeof a!=='string'||a.length>80)||!Number.isInteger(raw.plays)||raw.plays<0||raw.plays>1000)error('読みの記録が正しくありません。');
  return {id:raw.id,date:new Date(raw.date).toISOString(),word,target,reading,other,answers:raw.answers.slice(),plays:raw.plays,hint:raw.hint,adultHelp:raw.adultHelp,correct:raw.correct,completed:raw.completed===true,practiceId:typeof raw.practiceId==='string'?raw.practiceId.slice(0,160):null,source:raw.source==='file'?'file':'speech'};
 }
 function normalizeState(raw){
  if(!raw||raw.version!==1||!Array.isArray(raw.profiles)||raw.profiles.length>500||!Array.isArray(raw.attempts)||raw.attempts.length>1000)error('読みの保存ファイルが正しくありません。');
  const profiles=raw.profiles.map(normalizeProfile);if(new Set(profiles.map(p=>p.word)).size!==profiles.length)error('同じお題の読みが重複しています。');
  const attempts=raw.attempts.map(normalizeAttempt);if(new Set(attempts.map(a=>a.id)).size!==attempts.length)error('同じ読みの記録番号が重複しています。');
  const state={version:1,enabled:raw.enabled!==false,auto:raw.auto===true,palette:raw.palette!==false,profiles,attempts,voiceURI:typeof raw.voiceURI==='string'?raw.voiceURI.slice(0,256):''};
  if(JSON.stringify(state).length>24000000)error('読みの保存データは24MB以内にしてください。');return state;
 }
 function unitAt(profile,index){let at=0;for(const unit of profile.units){const end=at+split(unit.text).length;if(index>=at&&index<end)return unit;at=end;}return null;}
 function foil(unit){return unit.other||((unit.reading||unit.audio)&&autoProfile(unit.text).units.every(u=>u.reading)?(hira(unit.reading)==='か'?'さ':'か'):'');}
 class Player{
  stop(){this.cancel?.();this.cancel=null;}
  play(reading,audio,before=()=>{}){
   this.stop();before();return new Promise((resolve,reject)=>{
    let done=false,timer,media;
    const finish=(problem)=>{if(done)return;done=true;clearTimeout(timer);if(this.cancel===cancel)this.cancel=null;if(problem){try{media?.pause();}catch{}reject(new Error(problem));}else resolve();};
    const cancel=()=>{try{media?.pause();root.speechSynthesis?.cancel();}catch{}finish('再生を停止しました。');};this.cancel=cancel;
    timer=setTimeout(()=>finish('音声を再生できませんでした。日本語音声か音声ファイルを確認してください。'),45000);
    if(audio){
     if(typeof root.Audio!=='function'){finish('この端末では音声を再生できません。');return;}
     media=new root.Audio(audio);media.onended=()=>finish();media.onerror=()=>finish('音声ファイルを再生できませんでした。');
     try{const p=media.play();p?.catch(()=>finish('音声を再生できませんでした。もう一度「きく」を押してください。'));}catch{finish('音声を再生できませんでした。');}return;
    }
    if(!reading||!root.speechSynthesis||!root.SpeechSynthesisUtterance){finish('日本語音声が利用できません。設定から音声ファイルを登録してください。');return;}
    const utterance=new root.SpeechSynthesisUtterance(reading);utterance.lang='ja-JP';utterance.rate=.85;
    const voice=(root.speechSynthesis.getVoices?.()||[]).find(v=>/^ja(?:-|_)/i.test(v.lang)&&this.voiceURI&&(v.voiceURI||v.name)===this.voiceURI);if(voice)utterance.voice=voice;
    this.utterance=utterance;utterance.onend=()=>finish();utterance.onerror=()=>finish('日本語音声を再生できませんでした。音声ファイルを登録することもできます。');
    try{root.speechSynthesis.speak(utterance);}catch{finish('日本語音声を再生できませんでした。');}
   });
  }
 }
 function el(tag,className,text){const n=document.createElement(tag);if(className)n.className=className;if(text!=null)n.textContent=text;return n;}
 function button(text,action){const n=el('button','btn',text);n.type='button';n.onclick=action;return n;}
 function input(label,value=''){const wrap=el('label','reading-field'),caption=el('span','',label),field=el('input');field.type='text';field.value=value;field.autocomplete='off';wrap.append(caption,field);return {wrap,field};}
 class Controller{
  constructor(app,options={}){
   this.app=app;this.archive=app.archive;this.player=options.player||new Player();this.state={version:1,enabled:true,auto:false,profiles:[],attempts:[]};this.writes=Promise.resolve();this.ready=this.load();this.bind();
  }
  async load(){try{const saved=await this.archive.state?.('readingLearning');if(saved)this.state=normalizeState(saved);}catch{this.loadFailed=true;this.status('読みの設定を開けませんでした。再読込してください。');}this.loaded=true;this.sync();}
  update(change){
   const task=this.writes.catch(()=>{}).then(async()=>{await this.ready;if(this.loadFailed)error('保存済みの読みを開けないため、上書きを中止しました。');const next=clone(this.state);change(next);const clean=normalizeState(next);await this.archive.saveState('readingLearning',clean);this.state=clean;return clean;});this.writes=task;return task;
  }
  profile(word){return this.state.profiles.find(p=>p.word===word)||autoProfile(word||'');}
  beforeSound(){this.player.voiceURI=this.state.voiceURI||'';this.app.silenceForReading?.();}
  status(message){const n=document.getElementById('readingStatus');if(n)n.textContent=message;}
  sync(){
   const hidden=!this.loaded||!this.state.enabled||!this.app.word;
   for(const id of ['btnReadingCurrent','btnReadingWhole']){const b=document.getElementById(id);if(b)b.hidden=hidden;}
   this.positionHeaderButton();
  }
  positionHeaderButton(){
   if(!root.getComputedStyle)return;const button=document.getElementById('btnReadingWhole');if(!button||button.hidden)return;
   const header=document.querySelector('header'),logo=document.querySelector('.logo'),actions=document.querySelector('.actions');if(!header||!logo||!actions)return;
   const h=header.getBoundingClientRect(),l=logo.getBoundingClientRect(),a=actions.getBoundingClientRect();
   const low=l.right-h.left+12,high=a.top>=l.bottom?h.width-10:a.left-h.left-10;
   const width=Math.max(0,high-low);button.style.fontSize='13px';button.style.maxWidth=width+'px';
   if(width<115)button.style.fontSize=Math.max(9,Math.min(13,(width-16)/7))+'px';
   const w=button.getBoundingClientRect().width;button.style.left=Math.max(low,Math.min(h.width*.5-w*.5,high-w))+'px';button.style.top=Math.max(4,l.top-h.top+(l.height-button.getBoundingClientRect().height)/2)+'px';
  }
  async palette(word,end){
   await this.ready;if(this.state.palette===false)return;const generation=this.listenGeneration=(this.listenGeneration||0)+1;this.status('');
   const before=word.slice(0,end),chars=split(before);if(!chars.length)return;
   const registered=this.state.profiles.find(p=>p.word===word),unit=registered&&unitAt(registered,chars.length-1);
   let item=unit&&(unit.reading||unit.audio)?unit:null;
   if(!item){const chunk=before.match(/[ぁ-ゖァ-ヶ][ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]?ー*$/u)?.[0];if(!chunk||'っッゃゅょぁぃぅぇぉゎャュョァィゥェォヮ'.includes(chunk))return;const p=this.profile(chunk);if(!p.reading&&!p.audio)return;item=p;}
   try{await this.player.play(item.reading,item.audio,()=>this.beforeSound());}catch(e){if(this.listenGeneration===generation&&!/停止しました/.test(e.message))this.status(e.message);}
  }
  bind(){
   const get=id=>document.getElementById(id);
   const safely=fn=>()=>Promise.resolve().then(fn).catch(e=>this.status(e.message));
   get('btnReadingCurrent').onclick=safely(()=>this.listen(false));get('btnReadingWhole').onclick=safely(()=>this.listen(true));get('btnReadingQuiz').onclick=safely(()=>this.openQuiz());
   get('btnDraftReading').onclick=safely(()=>this.listen(true,this.app.lessonLibrary?.word.value));get('btnDraftQuiz').onclick=safely(()=>this.openQuiz(this.app.lessonLibrary?.word.value,true));
   get('btnReadingSettings').onclick=()=>this.openTeacher();get('btnCloseReadingSettings').onclick=()=>this.closeTeacher();get('btnCloseReadingQuiz').onclick=()=>this.closeQuiz();
   root.addEventListener?.('resize',()=>this.positionHeaderButton());document.fonts?.ready?.then(()=>this.positionHeaderButton());
   for(const id of ['btnOpenSelect','btnOpenRecord','btnSettings'])get(id)?.addEventListener('click',()=>this.player.stop());
   root.speechSynthesis?.addEventListener?.('voiceschanged',()=>this.voiceRefresh?.());
   document.addEventListener('visibilitychange',()=>{if(document.hidden)this.player.stop();});root.addEventListener?.('pagehide',()=>this.player.stop());
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){if(get('modalReadingQuiz').classList.contains('open'))this.closeQuiz();else if(get('modalReadingSettings').classList.contains('open'))this.closeTeacher();}});
  }
  async listen(whole=false,word=this.app.word){
   await this.ready;const generation=this.listenGeneration=(this.listenGeneration||0)+1;if(!word)return this.status('さきに おだいを えらんでね。');const p=this.profile(word),unit=unitAt(p,this.app.cIdx||0),item=whole?p:unit;
   if(!item||!item.reading&&!item.audio)return this.status('この よみは、せっていで おとなのひとに とうろくしてもらってね。ちいさい「っ」や「ー」は、ことば ぜんたいで きこう。');
   this.status('');try{await this.player.play(item.reading,item.audio,()=>this.beforeSound());if(this.listenGeneration===generation)this.status('');}catch(e){if(this.listenGeneration===generation&&!/停止しました/.test(e.message))this.status(e.message);}
  }
  onCharacter(){
   this.sync();if(!this.loaded||!this.state.enabled||!this.state.auto||this.app.practiceEnded?.()||this.app.preparingWord||this.app.awaitingArrival||this.app.transitioning||document.hidden||document.querySelector('.modal-overlay.open'))return;
   const key=this.app.practiceId+':'+this.app.cIdx;if(key===this.autoKey)return;this.autoKey=key;this.listen(false);
  }
  async openTeacher(){
   await this.ready;this.player.stop();this.app.pauseForReading?.();this.returnFocus=document.activeElement;
   document.getElementById('modalReadingSettings').classList.add('open');this.drawTeacher();document.getElementById('btnCloseReadingSettings').focus?.();
  }
  closeTeacher(){this.audioEditor?.close();document.getElementById('modalReadingSettings').classList.remove('open');this.player.stop();this.sync();this.returnFocus?.focus?.();this.app.updateOrientation?.();}
  drawTeacher(){
   const host=document.getElementById('readingSettingsBody');host.replaceChildren();
   const intro=el('p','','文字と音を結び付ける練習です。読みの成績は筆跡の合格とは別に記録します。合成音声の読みは教師が確認してください。名前・漢字は自動で読みを推測しません。');host.append(intro);
   const options=el('div','reading-option-row');for(const [key,text]of [['enabled','練習画面に読みのボタンを表示する'],['palette','文字ボタンを押したときに読む'],['auto','文字に移ったら読みを自動再生する（初期はオフ）']]){const wrap=el('label'),field=el('input');field.type='checkbox';field.checked=this.state[key];field.onchange=async()=>{field.disabled=true;try{await this.update(s=>{s[key]=field.checked;});this.sync();}catch(e){field.checked=this.state[key];this.teacherStatus.textContent=e.message;}finally{field.disabled=false;}};wrap.append(field,el('span','',text));options.append(wrap);}host.append(options);
   const voiceBox=el('section','reading-voice-settings'),voiceLabel=el('label','reading-field'),voiceSelect=el('select');voiceSelect.setAttribute('aria-label','アプリの日本語読み上げ音声');voiceLabel.append(el('span','','読み上げ音声（この端末で使える日本語音声）'),voiceSelect);
   const populateVoices=()=>{voiceSelect.replaceChildren();const standard=el('option','','端末・ブラウザの標準音声');standard.value='';voiceSelect.append(standard);const voices=(root.speechSynthesis?.getVoices?.()||[]).filter(v=>/^ja(?:-|_)/i.test(v.lang));for(const v of voices){const o=el('option','',v.name);o.value=v.voiceURI||v.name;voiceSelect.append(o);}if(this.state.voiceURI&&!voices.some(v=>(v.voiceURI||v.name)===this.state.voiceURI)){const o=el('option','','保存した声はこの端末にありません（標準音声を使用）');o.value=this.state.voiceURI;voiceSelect.append(o);}voiceSelect.value=this.state.voiceURI||'';};
   voiceSelect.onchange=async()=>{voiceSelect.disabled=true;try{await this.update(s=>{s.voiceURI=voiceSelect.value;});this.teacherStatus.textContent='音声を保存しました。試聴して確認してください。';}catch(e){this.teacherStatus.textContent=e.message;}finally{voiceSelect.disabled=false;}};
   this.voiceRefresh=populateVoices;populateVoices();voiceBox.append(voiceLabel,button('音声一覧を更新',populateVoices),button('声をためす',async()=>{try{await this.player.play('あいうえお','',()=>this.beforeSound());}catch(e){this.teacherStatus.textContent=e.message;}}),el('p','reading-note','以前の版では日本語音声一覧の先頭を固定指定していました。標準音声では固定指定をせず、ここで選ぶとアプリ内の声を指定します。iPadのアクセシビリティの声と一致するとは限りません。'));host.append(voiceBox);
   const note=el('p','reading-note','名前・自作文字も登録できます。「きゃ」のように複数の文字を１つの音としてまとめられます。「っ」「ー」を無理に単独で読ませず、まとめる区切りを教師が調整してください。句読点の音声は空欄にできます。');host.append(note);
   const top=el('div','reading-edit-top'),prompt=input('登録するお題',this.app.lessonLibrary?.word.value||this.app.word||'');prompt.field.maxLength=80;
   const saved=el('select');saved.setAttribute('aria-label','登録済みの読み');saved.append(el('option','','登録済みのお題から選ぶ'));saved.children[0].value='';for(const p of this.state.profiles){const o=el('option','',p.word);o.value=p.word;saved.append(o);}saved.onchange=()=>{if(saved.value){prompt.field.value=saved.value;draw();}};
   top.append(prompt.wrap,button('このお題を編集する',()=>draw()),saved);host.append(top);
   const editor=el('section','reading-profile-editor');host.append(editor);this.teacherStatus=el('p','reading-save-status');this.teacherStatus.setAttribute('role','status');host.append(this.teacherStatus);
   let editing,rows=[],whole,wholeAudio;
   const audioUpload=(value,change)=>{
    let current=value;const wrap=el('div','reading-audio-upload'),file=el('input');file.type='file';file.accept='audio/*';const state=el('span','',value?'音声あり':'合成音声を使います');state.setAttribute('role','status');
    const accept=data=>{current=clip(data);change(current);state.textContent=current?'音声あり（読みを保存すると登録）':'合成音声を使います';};
    file.setAttribute('aria-label','読みの音声ファイル（2MB以内）');file.onchange=async()=>{try{const f=file.files?.[0];if(!f)return;if(f.size>2*1024*1024)error('音声は2MB以内にしてください。');const data=await new Promise((resolve,reject)=>{const r=new root.FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('音声を読めませんでした。'));r.readAsDataURL(f);});accept(data);}catch(e){this.teacherStatus.textContent=e.message;}};
    const edit=button('録音・編集',()=>{if(!root.MonjiReadingAudio)return;this.audioEditor||=new MonjiReadingAudio.Editor({beforeSound:()=>this.beforeSound(),stop:()=>this.player.stop()});this.audioEditor.open(current,accept);});
    wrap.append(file,edit,state,button('音声を外す',()=>{accept('');file.value='';}));return wrap;
   };
   const draw=()=>{
    try{const word=plain(prompt.field.value,80);if(!word||split(word).length>20||/\s/u.test(word))error('20文字以内のお題を入れてください。');editing=clone(this.profile(word));}catch(e){this.teacherStatus.textContent=e.message;return;}
    editor.replaceChildren();rows=[];whole=input('お題全体の読み',editing.reading);wholeAudio=editing.audio||'';const sections=input('音の区切り（／で区切る）',editing.units.map(u=>u.text).join('／'));editor.append(whole.wrap,audioUpload(wholeAudio,v=>{wholeAudio=v;}),sections.wrap);
    const unitList=el('div','reading-unit-list');const buildUnits=()=>{const old=rows.map(r=>({text:r.text,reading:r.reading.field.value,other:r.other.field.value,audio:r.audio}));rows=[];unitList.replaceChildren();for(const [position,text]of sections.field.value.split(/[／/]/).map(s=>s.trim()).filter(Boolean).entries()){const original=(old[position]?.text===text?old[position]:null)||(editing.units[position]?.text===text?editing.units[position]:null)||autoProfile(text),row={text,audio:original.audio||''};const box=el('div','reading-unit-row'),title=el('strong','',text);row.reading=input('このまとまりの読み',original.reading||'');row.other=input('２択のもう一方（かな）',original.other||'');row.other.field.maxLength=12;box.append(title,row.reading.wrap,row.other.wrap,audioUpload(row.audio,v=>{row.audio=v;}),button('ためしに聞く',async()=>{try{await this.player.play(row.reading.field.value,row.audio,()=>this.beforeSound());}catch(e){this.teacherStatus.textContent=e.message;}}));rows.push(row);unitList.append(box);}};
    editor.append(button('区切りを反映する',buildUnits),unitList);buildUnits();
    const save=button('読みを保存する',async()=>{save.disabled=true;try{if(prompt.field.value.trim()!==editing.word)error('お題を変更した場合は「このお題を編集する」を押してください。');if(rows.map(r=>r.text).join('／')!==sections.field.value.split(/[／/]/).map(s=>s.trim()).filter(Boolean).join('／'))error('変更した区切りを反映してください。');const data=normalizeProfile({word:editing.word,reading:whole.field.value,audio:wholeAudio,units:rows.map(r=>({text:r.text,reading:r.reading.field.value,other:r.other.field.value,audio:r.audio}))});await this.update(s=>{s.profiles=[data,...s.profiles.filter(p=>p.word!==data.word)];});this.teacherStatus.textContent='読みを保存しました。練習前に音声を確認してください。';}catch(e){this.teacherStatus.textContent=e.message;}finally{save.disabled=false;}});
    const remove=button('このお題の読み登録を削除',async()=>{if(!root.window?.confirm?.('このお題の読み登録だけを削除しますか？筆跡は残します。'))return;try{await this.update(s=>{s.profiles=s.profiles.filter(p=>p.word!==editing.word);});this.teacherStatus.textContent='読みの登録を削除しました。';draw();}catch(e){this.teacherStatus.textContent=e.message;}});
    editor.append(button('お題全体をためしに聞く',async()=>{try{await this.player.play(whole.field.value,wholeAudio,()=>this.beforeSound());}catch(e){this.teacherStatus.textContent=e.message;}}),save,remove);
   };if(prompt.field.value)draw();
   const history=el('details','reading-history'),summary=el('summary','','読みの練習記録（最新1000件）');history.append(summary);const list=el('div');for(const a of this.state.attempts){const row=el('p','',`${new Date(a.date).toLocaleString('ja-JP')}　${a.word}／${a.target}　最初の回答：${a.answers[0]||'未回答'}　${a.correct?'正解':'未正解'}　再生${a.plays}回　ヒント${a.hint?'あり':'なし'}　援助${a.adultHelp?'あり':'なし'}${a.completed?'':'（途中終了）'}`);list.append(row);}history.append(list);host.append(history);
   const transfer=el('details','reading-transfer'),caption=el('summary','','別のiPadへの保存・復元');transfer.append(caption,el('p','','読みの登録・音声・練習記録をまとめて保存します。読みのデータはこの専用ファイルを使います。通常の筆跡JSONとは別です。自作文字の字形は、お手本ファイルも別途移してください。復元時は既存の読み登録を優先して追加します。'));
   const exportButton=button('読みのファイルを保存',async()=>{await this.writes.catch(()=>{});this.app.downloadJSON({format:'monjibotaru4-reading',...this.state},'monjibotaru4-reading.json');}),file=el('input');file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','読みの保存ファイル');
   const restore=button('確認して読みを復元する',async()=>{restore.disabled=true;try{const f=file.files?.[0];if(!f||f.size>24*1024*1024)error('24MB以内の読みのJSONを選んでください。');const raw=JSON.parse(await f.text());if(raw.format!=='monjibotaru4-reading')error('読みの専用ファイルを選んでください。');const data=normalizeState(raw);if(!root.window?.confirm?.(`読み${data.profiles.length}件、記録${data.attempts.length}件を確認しました。既存の内容を残して追加しますか？`))return;await this.update(s=>{const words=new Set(s.profiles.map(p=>p.word)),ids=new Set(s.attempts.map(a=>a.id));s.profiles.push(...data.profiles.filter(p=>!words.has(p.word)));s.attempts=[...s.attempts,...data.attempts.filter(a=>!ids.has(a.id))].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,1000);});this.drawTeacher();this.teacherStatus.textContent='読みと記録を復元しました。音声と自作文字の表示を確認してください。';}catch(e){this.teacherStatus.textContent=e.message;}finally{restore.disabled=false;}});transfer.append(exportButton,file,restore);host.append(transfer);
  }
  async openQuiz(word=this.app.word,fromDraft=false){
   await this.ready;if(!word)return this.status('さきに おだいを えらんでね。');this.player.stop();this.app.pauseForReading?.();this.quizReturn=document.activeElement;this.quizFromDraft=fromDraft;this.quizWord=word;this.quiz=null;
   const modal=document.getElementById('modalReadingQuiz');modal.classList.add('open');const body=document.getElementById('readingQuizBody');body.replaceChildren();
   body.append(el('p','reading-quiz-intro','おとを きいて、おなじ もじを えらぼう。'));
   const picker=el('select');picker.setAttribute('aria-label','練習する文字・音のまとまり');const profile=this.profile(word);for(const [i,u]of profile.units.entries()){const o=el('option','',u.text);o.value=String(i);picker.append(o);}const current=fromDraft?0:Math.max(0,profile.units.indexOf(unitAt(profile,this.app.cIdx||0)));picker.value=String(current);
   const start=button('このもじで れんしゅう',async()=>{await this.finishQuiz(false);this.makeQuestion(profile,Number(picker.value));});const teacher=el('details','reading-quiz-config');teacher.append(el('summary','','おとなの方へ：練習する文字'),picker,start);body.append(teacher);
   this.quizArea=el('div','reading-question');body.append(this.quizArea);this.makeQuestion(profile,current);document.getElementById('btnCloseReadingQuiz').focus?.();
  }
  makeQuestion(profile,index){
   this.player.stop();this.quizArea.replaceChildren();const unit=profile.units[index],other=unit&&foil(unit);
   if(!unit||!unit.reading&&!unit.audio||!other){this.quizArea.append(el('p','','この もじの よみと、２たくの もじを、せっていで おとなのひとに とうろくしてもらってね。'));return;}
   const id=root.crypto?.randomUUID?.()||Date.now()+'-'+Math.random();const q=this.quiz={id,date:new Date().toISOString(),word:profile.word,target:unit.text,reading:unit.reading,other,answers:[],plays:0,hint:false,adultHelp:false,correct:false,completed:false,practiceId:this.quizFromDraft?null:this.app.practiceId||null,source:unit.audio?'file':'speech',heard:false,busy:false};
   const status=el('p','reading-question-status','「おとを きく」を おしてね。');status.setAttribute('role','status');const choices=el('div','reading-choices');const options=[unit.text,other];if(Math.random()<.5)options.reverse();q.buttons=[];
   const play=button('おとを きく',async()=>{
    if(q.busy||this.quiz!==q)return;q.busy=true;play.disabled=true;q.buttons.forEach(b=>b.disabled=true);status.textContent='きいているよ。';
    try{await this.player.play(unit.reading,unit.audio,()=>this.beforeSound());if(this.quiz!==q)return;q.plays++;q.heard=true;status.textContent='おなじ おとの もじを えらんでね。';await this.persistQuestion(q);}
    catch(e){if(this.quiz===q)status.textContent=e.message;}finally{if(this.quiz===q){q.busy=false;play.disabled=false;q.buttons.forEach(b=>b.disabled=!q.heard||q.correct);}}
   });q.play=play;
   for(const text of options){const choice=button(text,async()=>{
    if(this.quiz!==q||q.busy||!q.heard||q.correct||q.answers.length>=50)return;q.busy=true;q.buttons.forEach(b=>b.disabled=true);q.answers.push(text);q.correct=text===unit.text;q.completed=q.correct;
    status.textContent=q.correct?'おなじ おとだね。':'もういちど きいて、えらんでみよう。';try{await this.persistQuestion(q);}catch(e){status.textContent=e.message;}finally{q.busy=false;if(this.quiz===q)q.buttons.forEach(b=>b.disabled=q.correct);}
   });choice.classList.add('reading-choice');choice.disabled=true;choice.setAttribute('aria-label',text);q.buttons.push(choice);choices.append(choice);}
   const hint=button('ヒント',async()=>{if(this.quiz!==q||!q.heard)return;q.hint=true;q.buttons.forEach(b=>b.classList.toggle('reading-hint',b.textContent===q.target));await this.persistQuestion(q).catch(e=>{status.textContent=e.message;});});
   const help=el('label','reading-adult-help'),check=el('input');check.type='checkbox';check.onchange=()=>{q.adultHelp=check.checked;if(q.plays)this.persistQuestion(q).catch(e=>{status.textContent=e.message;});};help.append(check,el('span','','大人の援助あり'));
   const again=button('もういちど',async()=>{if(q.busy)return;await this.finishQuiz(false);this.makeQuestion(profile,index);});
   const write=button('かいてみる',async()=>{if(q.busy)return;await this.closeQuiz();if(this.quizFromDraft){const library=this.app.lessonLibrary;(library?.mode==='sequence'?library.queueStart:library?.start)?.click();}});
   this.quizArea.append(play,choices,status,hint,again,write,help);
  }
  persistQuestion(q){return this.update(s=>{const record=normalizeAttempt(q);s.attempts=[record,...s.attempts.filter(a=>a.id!==q.id)].slice(0,1000);});}
  async finishQuiz(completed){const q=this.quiz;if(!q)return;this.quiz=null;this.player.stop();if(completed)q.completed=true;if(q.plays||q.answers.length)try{await this.persistQuestion(q);}catch(e){this.status(e.message);}}
  async closeQuiz(){await this.finishQuiz(false);document.getElementById('modalReadingQuiz').classList.remove('open');this.quizReturn?.focus?.();this.app.updateOrientation?.();}
 }
 root.MonjiReading={BASIC,hira,autoProfile,normalizeProfile,normalizeState,normalizeAttempt,unitAt,foil,Player,Controller};
 if(typeof module!=='undefined')module.exports=root.MonjiReading;
})(globalThis);
