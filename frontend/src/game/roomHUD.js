import { notebook, notebookStatus } from "./notebook.js";

// UI 좌표만 사용합니다. 기존 RoomScene의 물리 좌표는 변경하지 않습니다.
export const ROOM_VIEW = { x: 72, y: 254, width: 1160, height: 583 };
const items = [
  ["smartphone", "스마트폰", "▣", "메시지 및 추가 질문 확인"],
  ["computer", "컴퓨터", "▤", "공식 정보 및 조건 확인"],
  ["telephone", "전화기", "☎", "공식 문의처 답변 확인"],
  ["notebook", "메모장", "▥", "확인한 정보를 비교 기록"],
  ["door", "출입문", "▯", "최종 판단 화면으로 이동"],
];
const array = value => Array.isArray(value) ? value : [];
const clean = value => typeof value === "string" ? value.trim() : "";
const shorten = (value, max) => Array.from(value).length > max
  ? Array.from(value).slice(0, max - 1).join("") + "…" : value;

export function roomHUDData(run, scenarioTitle) {
  const server = Boolean(run.sessionId);
  const posting = run.backendScenarioId === "SIDE" ? run.sideJobPosting : run.jobPosting;
  const company = clean(posting?.companyName);
  const position = clean(posting?.position);
  const info = [company, position].filter(Boolean).join(" · ");
  const detail = [clean(posting?.employmentType ?? posting?.workType), clean(posting?.workPeriod)].filter(Boolean).join(" · ");
  const messages = array(run.messages);
  const read = new Set(array(run.viewedMessageIds));
  const unread = server ? new Set(messages.filter(m => m?.id && !read.has(m.id)).map(m => m.id)).size : null;
  const book = server ? notebook(run) : null;
  const done = server ? [
    read.size > 0,
    array(run.viewedPageIds).length > 0,
    array(run.usedInquiryIds).length > 0,
    book.everSaved,
    run.decision?.receipt?.status === "COMPLETED",
  ] : [
    Object.keys(run.smartphoneData?.messages ?? {}).length > 0,
    array(run.computerPages).some(id => id !== "home"),
    array(run.smartphoneData?.call?.asked).length > 0,
    Boolean(clean(run.memo)),
    array(run.investigatedObjects).includes("door"),
  ];
  return {
    server, unread, done, count: done.filter(Boolean).length,
    title: shorten(info ? `${info} 조사` : `${scenarioTitle} 조사`, 32),
    info: shorten(info || (server ? "사례 정보 없음" : "로컬 데모 사례"), 45),
    detail: shorten(detail || (server ? "서버 배정 사례" : "시연용 데이터 · 실제 평가 미연결"), 35),
    evidenceCount: book?.evidence.length ?? 0,
    memoStatus: book ? notebookStatus(book) : "로컬 메모",
    notice: server ? (unread ? "새 메시지를 확인하세요." : "해금된 메시지를 모두 확인했습니다.") : "데모 모드 · 로컬 조사 화면",
  };
}

export function createRoomHUD(scene, run, scenarioTitle, onNavigate) {
  const color = { panel: 0x151c45, inner: 0x19245b, stroke: 0x396aca, cyan: 0x22d5ed, orange: 0xffad32, blue: 0x1975f5 };
  const panel = (x,y,w,h,fill=color.panel,stroke=color.stroke,r=20) => {
    const g=scene.add.graphics();
    g.fillStyle(fill,1).fillRoundedRect(x,y,w,h,r);
    g.lineStyle(2,stroke,1).strokeRoundedRect(x,y,w,h,r);
    return g;
  };
  const text = (x,y,value,size=20,fill="#f3f6ff",bold=false,width=0) => scene.add.text(x,y,value,{
    fontFamily:"'Noto Sans KR', sans-serif", fontSize:`${size}px`, color:fill,
    fontStyle:bold?"bold":"normal", ...(width?{wordWrap:{width,useAdvancedWrap:true}}:{})
  });
  const center = (x,y,value,size,fill,bold=false) => text(x,y,value,size,fill,bold).setOrigin(.5);
  const pill=(x,y,w,h,value,active=false)=>{
    panel(x,y,w,h,active?color.blue:color.inner,active?color.cyan:color.stroke,h/2);
    return center(x+w/2,y+h/2,value,16,active?"#ffffff":"#aebcde",active);
  };
  const hit=(x,y,w,h,callback)=>{
    const zone=scene.add.zone(x+w/2,y+h/2,w,h).setInteractive({useHandCursor:true});
    zone.on("pointerdown",()=>{if(scene.scene.isActive()&&!scene.modalOpening)callback();});
    return zone;
  };
  if(scene.textures.exists("roomBg")) scene.add.image(960,540,"roomBg").setDisplaySize(1920,1080);
  else {
    scene.add.rectangle(960,540,1920,1080,0x0d1232);
    panel(64,38,1792,90);text(94,60,"ScamGuard",34,"#ffffff",true);
  }
  const steps=[["1 시나리오 선택",1329,140],["2 정보 조사",1480,112],["3 최종 판단",1603,112],["4 AI 피드백",1726,112]];
  steps.forEach(([name,x,w],i)=>pill(x,60,w,44,name,i===1));
  // 좌측: 사례 제목, 방, 오브젝트 메뉴
  panel(50,160,1204,862);
  panel(52,162,1200,80,color.inner,color.inner,18);
  text(78,174,`CASE ${String(run.scenarioId).padStart(2,"0")} · ${scenarioTitle}`,18,"#22d5ed",true);
  const title=text(78,199,"",28,"#ffffff",true);
  panel(1040,177,188,43,color.blue,color.cyan,21);
  const unread=center(1134,198,"",18,"#ffffff",true);
  panel(70,252,1164,587,0x252e57,color.stroke,16);
  panel(78,848,1148,53,color.inner,color.stroke,20);
  const hint=center(652,874,"",19,"#f3f6ff");
  const nav=[];
  items.forEach(([id,name,icon],i)=>{
    const x=80+i*230;
    const box=panel(x,916,216,88,color.inner,color.stroke,18);
    const symbol=center(x+108,941,icon,26,"#22d5ed",true);
    center(x+108,979,name,20,"#ffffff",true);
    hit(x,916,216,88,()=>onNavigate(id));
    nav.push({id,box,symbol,x});
  });
  // 우측: 사례 정보
  panel(1300,160,570,196,color.inner);
  text(1324,180,`${scenarioTitle} 조사 중`,26,"#ffffff",true);
  panel(1713,179,134,32,0x151c45,color.orange,16);
  center(1780,195,"난이도 비공개",15,"#ffad32",true);
  const info=text(1324,222,"",20,"#22d5ed",true,520);
  const detail=text(1324,258,"",18,"#aebcde",false,520);
  panel(1324,302,522,42,color.panel,color.panel,13);
  scene.add.circle(1343,323,5,color.orange);
  const notice=text(1358,312,"",17,"#ffffff",false,478);
  // 우측: 활동 진행 현황 (평가 점수와 별개)
  panel(1300,380,570,338);
  text(1324,399,"활동 현황",26,"#ffffff",true);
  const count=text(1844,404,"",20,"#22d5ed",true).setOrigin(1,0);
  panel(1324,443,522,10,0x253675,0x253675,5);
  const progress=scene.add.graphics();
  const rows=items.map(([id,name,icon,description],i)=>{
    const y=463+i*45;
    const bg=panel(1324,y,522,42,color.inner,color.inner,10);
    const check=text(1336,y+7,"○",22,"#aebcde",true);
    text(1370,y+2,name,19,"#ffffff",true);
    text(1370,y+24,description,13,"#aebcde");
    return {bg,check};
  });
  text(1324,689,"다섯 활동을 모두 마쳐도 놓친 핵심 단서가 있을 수 있습니다.",17,"#b7c6e6");
  // 우측: 메모 상태 및 최종 판단 버튼
  panel(1300,730,570,174);
  text(1324,747,"조사 메모",24,"#ffffff",true);
  const memoStatus=text(1846,752,"",16,"#aebcde").setOrigin(1,0);
  panel(1324,785,522,102,color.inner);
  const memo=text(1340,795,"",20,"#22d5ed",true);
  text(1340,836,"자세한 내용은 메모장에서 확인하세요.",17,"#aebcde",false,486);
  panel(1300,928,570,64,color.blue,color.cyan,20);
  center(1585,960,"▯  출입문으로 이동 · 최종 판단",24,"#ffffff",true);
  hit(1300,928,570,64,()=>onNavigate("door"));
  let last=""; let selected=null;
  function select(id){
    if(selected===id)return;
    selected=id;
    for(const n of nav){
      const active=n.id===id;
      n.box.clear().fillStyle(color.inner,1).fillRoundedRect(n.x,916,216,88,18);
      n.box.lineStyle(active?3:2,active?color.orange:color.stroke,1).strokeRoundedRect(n.x,916,216,88,18);
      n.symbol.setColor(active?"#ffad32":"#22d5ed");
    }
  }
  function update(){
    const data=roomHUDData(run,scenarioTitle);
    const key=JSON.stringify(data);
    if(key===last)return;last=key;
    title.setFontSize(28).setText(data.title);
    if(title.width > 940) title.setFontSize(Math.floor(28 * 940 / title.width));
    unread.setText(data.server?`● 새 메시지 ${data.unread}`:"데모 모드");
    info.setWordWrapWidth(0).setFontSize(20).setText(data.info);
    if(info.width > 520) info.setFontSize(Math.floor(20 * 520 / info.width));
    detail.setText(data.detail); notice.setText(data.notice);
    count.setText(`${data.count} / 5`);
    progress.clear();
    if(data.count)progress.fillStyle(color.cyan,1).fillRoundedRect(1324,443,522*data.count/5,10,5);
    rows.forEach((row,i)=>{
      row.bg.setVisible(data.done[i]);
      row.check.setText(data.done[i]?"✓":"○").setColor(data.done[i]?"#35dba0":"#aebcde");
    });
    memo.setText(data.server ? "수집한 근거 " + data.evidenceCount + "개" : "조사 메모장");
    memoStatus.setText(data.memoStatus);
  }
  update();
  return {hint,select,update};
}
