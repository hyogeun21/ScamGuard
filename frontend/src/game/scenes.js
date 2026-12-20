import { serverInvestigationEnabled } from "./investigation";
import { preloadGameAudio, getGameAudio } from "./gameAudio";
import { WALK_DISPLAY, walkDirection, registerPlayerWalk, updatePlayerWalk } from "./playerWalk";
import roomLayout from "./room-layout.json";
import mainMenuLayout from "./main-menu-layout.json";
import questAnimation from "./quest-animation.json";
import { playerFacing, PLAYER_FRONT, PLAYER_CROPS, visiblePlayerSize, syncPlayerBody } from "./playerFacing";
import exitLayout from "./exit-layout.json";
import Phaser from "phaser";
import { ASSETS, UI, OBJECTS, PLAYER, ROOM, ROOM_COLLIDERS, DECORATIONS } from "./config";
import { SCENARIOS, getScenario } from "./content";
import { createRunData, createServerRunData, nearestObject, rememberOnce, initialGuideTarget, investigationLockReason } from "./state";
import { moveWithCollisions, safeSpawn } from "./collision";
import { DEMO_MODE, getScenarios, isPlayable, startSession } from "./api";
import { ROOM_VIEW, createRoomHUD } from "./roomHUD";

function label(scene, x, y, value, size = 30, color = "#edf0dc") {
  return scene.add
    .text(x, y, value, {
      fontFamily: "'Noto Sans KR', sans-serif",
      fontSize: `${size}px`,
      color,
      align: "center",
      wordWrap: { width: 1500 },
    })
    .setOrigin(0.5);
}
function background(scene, key) {
  if (scene.textures.exists(key))
    return scene.add.image(960, 540, key).setDisplaySize(1920, 1080);
  scene.add.rectangle(960, 540, 1920, 1080, 0x172d32);
  for (let i = 0; i < 15; i++)
    scene.add
      .line(0, 0, 120 + i * 120, 0, 120 + i * 120, 1080, 0x759483, 0.07)
      .setOrigin(0);
}
function button(scene, key, rect, caption, onClick, style = null) {
  const { x, y, w, h } = rect;
  let object;
  if (style) {
    object = scene.add.container(x, y);
    const box = scene.add.graphics();
    box.fillStyle(style.fill, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 22);
    box.lineStyle(2.5, style.stroke, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 22);
    const text = label(scene, 0, 0, caption, 30, "#ffffff").setFontStyle("bold");
    object.add([box, text]).setSize(w, h);
  } else if (scene.textures.exists(key))
    object = scene.add.image(x, y, key).setDisplaySize(w, h);
  else {
    object = scene.add.container(x, y);
    const box = scene.add
      .rectangle(0, 0, w, h, 0x3a554f)
      .setStrokeStyle(2, 0xaab991);
    object.add([box, label(scene, 0, 0, caption, 30)]).setSize(w, h);
  }
  object.setInteractive({ useHandCursor: true });
  object.on("pointerover", () => object.setAlpha(0.8));
  object.on("pointerout", () => object.setAlpha(1));
  object.on("pointerdown", () => {
    if (scene.scene.isActive() && !scene.modalOpening) {
      getGameAudio(scene.game).interact("button");
      onClick();
    }
  });
  return object;
}
// Static menu introductions: UI text stays editable rather than being baked into PNGs.
function drawMainFeatureCards(scene) {
  for (const { x, y, width, height, title, description } of mainMenuLayout.featureCards) {
    const panel = scene.add.graphics();
    panel.fillStyle(0x151c45, 1).fillRoundedRect(x, y, width, height, 25);
    panel.lineStyle(1.5, 0x396aca, 1).strokeRoundedRect(x, y, width, height, 25);
    scene.add.text(x + 28, y + 33, title, {
      fontFamily: "'Noto Sans KR', sans-serif",
      fontSize: "24px", fontStyle: "bold", color: "#f3f6ff",
    });
    scene.add.text(x + 28, y + 69, description, {
      fontFamily: "'Noto Sans KR', sans-serif",
      fontSize: "18px", color: "#aebcde",
      wordWrap: { width: width - 56 },
    });
  }
}
function registerEscape(scene, callback) {
  const handle = (event) => {
    if (!event.repeat && !scene.modalOpening) {
      getGameAudio(scene.game).interact("button");
      callback();
    }
  };
  scene.input.keyboard.on("keydown-ESC", handle);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
    scene.input.keyboard.off("keydown-ESC", handle),
  );
}
function enableModals(scene) {
  scene.modalOpening = false;
  const resume = () => {
    scene.modalOpening = false;
    scene.input.keyboard.resetKeys();
  };
  scene.events.on(Phaser.Scenes.Events.RESUME, resume);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
    scene.events.off(Phaser.Scenes.Events.RESUME, resume),
  );
}
function openOverlay(scene, data) {
  if (scene.modalOpening || scene.scene.isActive("Overlay")) return;
  scene.modalOpening = true;
  scene.stopWalking?.();
  scene.input.keyboard.resetKeys();
  scene.scene.launch("Overlay", { ...data, parentScene: scene.scene.key });
  scene.scene.pause();
}

export class BootScene extends Phaser.Scene {
  constructor() {
    super("Boot");
  }
  preload() {
    preloadGameAudio(this);
    label(this, 960, 500, "SCAMGUARD", 70, "#dfbd84");
    const status = label(this, 960, 610, "이미지 불러오는 중…", 25);
    this.missing = [];
    this.load.on("loaderror", (file) => this.missing.push(file.key));
    this.load.on("progress", (value) =>
      status.setText(`이미지 불러오는 중 ${Math.round(value * 100)}%`),
    );
    this.load.image("playerWalk", "/assets/player-walk-sheet.png");
    this.load.spritesheet("questFrames", "/assets/quest-bubble-frames.png", {
      frameWidth: questAnimation.width, frameHeight: questAnimation.height,
    });
    for (const [key, file] of Object.entries(ASSETS))
      this.load.image(key, `/assets/${file}`);
  }
  create() {
    // Ignore transparent padding without altering the replacement PNG.
    for (const [key, crop] of Object.entries(PLAYER_CROPS)) {
      if (this.textures.exists(key)) this.textures.get(key).add("profile", 0, crop.x, crop.y, crop.w, crop.h);
    }
    registerPlayerWalk(this);
    this.registry.set("missingAssets", this.missing);
    this.scene.start("Main");
  }
}

export class MainScene extends Phaser.Scene {
  constructor() {
    super("Main");
  }
  create() {
    getGameAudio(this.game).startBgm();
    enableModals(this);
    background(this, "mainBg");
    if (!this.textures.exists("mainBg")) {
      label(this, 960, 230, "SCAMGUARD", 100, "#dfbd84");
      label(this, 960, 350, "사기를 읽는 힘 · 사기방지 교육용 게임", 30);
      label(
        this,
        960,
        1020,
        "임시 화면 · public/assets에 이미지를 넣으면 해당 이미지로 표시됩니다.",
        21,
        "#9eafa0",
      );
    }
    drawMainFeatureCards(this);
    button(this, "mainHelp", UI.main.help, "게임 방법", () =>
      openOverlay(this, { type: "help" }),
      { fill: 0x0e1235, stroke: 0x00d9fa },
    );
    button(this, "mainStart", UI.main.start, "게임 시작", () =>
      this.scene.start("Scenario"),
    );
    button(this, "mainExit", UI.main.exit, "게임 종료", () =>
      openOverlay(this, { type: "exit" }),
    );
  }
}

export class ScenarioScene extends Phaser.Scene {
  constructor() {
    super("Scenario");
  }

  create() {
    getGameAudio(this.game).startBgm();
    this.modalOpening = false;
    // Figma의 초기 선택 상태: JOB (채용 사기).
    this.selectedId = DEMO_MODE ? SCENARIOS[0].id : null;
    let alive = true;
    let rows = [];
    let loading = false;
    let starting = false;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { alive = false; });
    background(this, "scenarioBg");

    const panel = (x, y, w, h, radius, fill, stroke, lineWidth = 1.5) => {
      const g = this.add.graphics();
      g.fillStyle(fill, 1).fillRoundedRect(x, y, w, h, radius);
      g.lineStyle(lineWidth, stroke, 1).strokeRoundedRect(x, y, w, h, radius);
      return g;
    };
    const text = (x, y, value, size, color = "#aebcde", bold = false) =>
      this.add.text(x, y, value, {
        fontFamily: "'Noto Sans KR', sans-serif",
        fontSize: `${size}px`,
        color,
        fontStyle: bold ? "bold" : "normal",
      }).setOrigin(0, 0.5);

    if (!this.textures.exists("scenarioBg")) {
      text(86, 70, "ScamGuard", 32, "#ffffff", true);
      text(86, 280, "4가지 시나리오 중 하나를 선택하세요", 48, "#ffffff", true);
      text(86, 338, "선택한 유형의 사례를 조사합니다.", 20);
    }

    const steps = [
      { label: "1 시나리오 선택", x: 1329, w: 140 },
      { label: "2 정보 조사", x: 1480, w: 112 },
      { label: "3 최종 판단", x: 1603, w: 112 },
      { label: "4 AI 피드백", x: 1726, w: 112 },
    ];
    steps.forEach((step, i) => {
      const active = i === 0;
      panel(step.x, 60, step.w, 44, 22,
        active ? 0x1975f5 : 0x182451,
        active ? 0x00d9fa : 0x396aca);
      label(this, step.x + step.w / 2, 82, step.label, 16,
        active ? "#ffffff" : "#aebcde").setFontStyle(active ? "bold" : "normal");
    });

    const back = text(86, 171, "← 시작 화면", 20);
    back.setInteractive({ useHandCursor: true });
    back.on("pointerover", () => back.setColor("#ffffff"));
    back.on("pointerout", () => back.setColor("#aebcde"));
    back.on("pointerdown", () => {
      if (!this.scene.isActive() || starting) return;
      getGameAudio(this.game).interact("button");
      this.scene.start("Main");
    });
    text(86, 222, "SCENARIO 01", 19, "#00d9fa", true);
    // 실제 서버의 무작위 사례 배정이 아직 연결되지 않았음을 표시합니다.
    const status = label(this, 960, 366, "", 17, "#aebcde");
    const available = id => DEMO_MODE || isPlayable(id, rows);
    const cardViews = [];

    this.selectionDecorations = [];
    SCENARIOS.forEach((s, i) => {
      const rect = UI.scenario.cards[i];
      const left = rect.x - rect.w / 2;
      const top = rect.y - rect.h / 2;
      const card = button(this, `scenario${s.id}`, rect, s.title, () => {
        if (loading || starting || !available(s.id)) return;
        this.selectedId = s.id;
        refresh();
      });
      const unavailable = label(this, rect.x, top + rect.h - 29,
        "준비 중", 20, "#ffffff").setBackgroundColor("#172344");
      cardViews.push({ id: s.id, card, unavailable });

      const outline = this.add.graphics();
      outline.lineStyle(12, 0x2475f5, 0.12)
        .strokeRoundedRect(left - 3, top - 3, rect.w + 6, rect.h + 6, 32);
      outline.lineStyle(4, 0xffad32, 1)
        .strokeRoundedRect(left + 2, top + 2, rect.w - 4, rect.h - 4, 30);

      const badgeX = left + rect.w - 220;
      const badgeY = top + 18;
      const badge = panel(badgeX, badgeY, 156, 42, 21, 0xffad32, 0xffad32);
      const badgeLabel = label(this, badgeX + 78, badgeY + 21,
        "● 선택됨", 18, "#11152d").setFontStyle("bold");

      const decoration = [outline, badge, badgeLabel];
      decoration.forEach(item => item.setVisible(s.id === this.selectedId));
      this.selectionDecorations.push(decoration);
    });

    panel(124, 1010, 1100, 52, 18, 0x182451, 0x396aca);
    this.add.circle(147, 1036, 6, 0xffad32);
    text(166, 1036, DEMO_MODE
      ? "데모 모드 · 로컬 예시 데이터로 진행합니다."
      : "선택 후 서버에서 사례를 배정받아 2D 공간에 입장합니다.", 16);

    const startButton = button(this, "scenarioStart", UI.scenario.start,
      "선택한 시나리오 시작", async () => {
        if (loading || starting || !available(this.selectedId)) return;
        starting = true;
        this.modalOpening = true;
        status.disableInteractive().setText("서버에서 사례를 배정받는 중…");
        refresh();
        let entered = false;
        try {
          const run = DEMO_MODE
            ? createRunData(this.selectedId)
            : createServerRunData(this.selectedId, await startSession(this.selectedId));
          if (!alive) return;
          this.registry.set("runData", run);
          entered = true;
          this.scene.start("Room");
        } catch (error) {
          if (!alive) return;
          status.setText(`${error.message} · 자동 재요청하지 않습니다.`);
        } finally {
          if (alive && !entered) {
            starting = false;
            this.modalOpening = false;
            refresh();
          }
        }
      }, { fill: 0x1975f5, stroke: 0x00d9fa });

    const refresh = () => {
      const enable = (object, allowed) => {
        if (allowed) object.setInteractive({ useHandCursor: true });
        else object.disableInteractive();
        object.setAlpha(allowed ? 1 : 0.45);
      };
      cardViews.forEach(({ id, card, unavailable }, i) => {
        const ready = available(id);
        enable(card, ready && !loading && !starting);
        unavailable.setVisible(!loading && !ready);
        this.selectionDecorations[i].forEach(item =>
          item.setVisible(ready && id === this.selectedId));
      });
      enable(startButton, !loading && !starting && available(this.selectedId));
    };

    const load = async () => {
      if (loading || starting || !alive) return;
      loading = true;
      status.disableInteractive().setText("서버 시나리오 목록 확인 중…");
      refresh();
      try {
        const result = await getScenarios();
        if (!alive) return;
        rows = result;
        this.selectedId = SCENARIOS.find(s => available(s.id))?.id ?? null;
        status.setText(this.selectedId === null
          ? "플레이 가능한 유형이 없습니다. DB 상태를 확인하세요."
          : "서버 연결 완료 · 실제 사례가 배정됩니다.");
      } catch (error) {
        if (!alive) return;
        rows = [];
        this.selectedId = null;
        status.setText(`${error.message} · 클릭하여 목록 재조회`)
          .setInteractive({ useHandCursor: true });
      } finally {
        if (alive) { loading = false; refresh(); }
      }
    };
    status.on("pointerdown", load);
    registerEscape(this, () => this.scene.start("Main"));
    if (DEMO_MODE) {
      status.setText("데모 모드 · 서버 미연결");
      refresh();
    } else load();
  }
}

export class RoomScene extends Phaser.Scene {
  constructor() {
    super("Room");
  }
  create() {
    getGameAudio(this.game).startBgm();
    enableModals(this);
    this.run = this.registry.get("runData");
    if (!this.run) {
      this.scene.start("Scenario");
      return;
    }
    this.nearest = null;
    // 방의 기존 월드 좌표는 그대로 유지합니다.
    const area = roomLayout.assets["room-play-area.png"];
    if (this.textures.exists("roomPlayArea")) this.add.image(area.x, area.y, "roomPlayArea")
      .setOrigin(0).setDisplaySize(area.width, area.height).setDepth(1);
    else this.add.rectangle(ROOM.x + ROOM.w / 2, ROOM.y + ROOM.h / 2,
      ROOM.w, ROOM.h, 0x252e57).setDepth(1);
    for (const data of DECORATIONS) this.add.image(data.x, data.y, data.id)
      .setDisplaySize(data.w, data.h).setDepth(10);
    this.solids = this.physics.add.staticGroup();
    for (const data of OBJECTS) {
      if (this.textures.exists(data.id))
        this.add
          .image(data.x, data.y, data.id)
          .setDisplaySize(data.w, data.h)
          .setDepth(10);
      else {
        this.add
          .rectangle(data.x, data.y, data.w, data.h, 0xcbb78d)
          .setStrokeStyle(3, 0x435e51)
          .setDepth(10);
        label(this, data.x, data.y + data.h / 2 + 28, data.name, 24).setDepth(
          11,
        );
      }
      this.solids.add(this.add.zone(data.x, data.y, data.bodyW, data.bodyH));
    }
    for (const r of ROOM_COLLIDERS)
      this.solids.add(this.add.zone(r.x, r.y, r.w, r.h));
    this.collisionRects = [
      ...OBJECTS.map((data) => ({
        x: data.x,
        y: data.y,
        w: data.bodyW,
        h: data.bodyH,
      })),
      ...ROOM_COLLIDERS,
    ];
    const { x, y } = safeSpawn(
      this.run.playerPosition,
      this.textures.exists("playerWalk") ? WALK_DISPLAY : PLAYER_FRONT,
      ROOM,
      this.collisionRects,
    );
    this.walkDirection = "front";
    this.hasWalkSprite = this.textures.exists("playerWalk");
    if (this.hasWalkSprite) this.player = this.physics.add.sprite(x, y, "playerWalk", "1")
      .setDisplaySize(WALK_DISPLAY.w, WALK_DISPLAY.h);
    else if (this.textures.exists("player"))
      this.player = this.physics.add
        .image(x, y, "player")
        .setDisplaySize(PLAYER_FRONT.w, PLAYER_FRONT.h);
    else {
      this.player = this.add
        .rectangle(x, y, PLAYER.w, PLAYER.h, 0xf0c078)
        .setStrokeStyle(3, 0x604a35);
      this.physics.add.existing(this.player);
    }
    this.player.setDepth(20);
    this.player.body.setCollideWorldBounds(true);
    this.physics.world.setBounds(ROOM.x, ROOM.y, ROOM.w, ROOM.h);
    // 이동은 연속 경로 충돌 검사로 결정합니다. Arcade의 중복 이동은 끕니다.
    this.player.body.moves = false;
    syncPlayerBody(this.player);
    this.eIcon = this.add.image(0, 0, "eIcon").setDisplaySize(146, 71).setDepth(100).setVisible(false);
    if (!this.anims.exists("questBlink")) this.anims.create({
      key: "questBlink", repeat: -1, frameRate: 1000,
      frames: questAnimation.durations.map((duration, frame) => ({ key: "questFrames", frame, duration: duration - 1 })),
    });
    this.questBubble = this.add.sprite(0, 0, "questFrames").setDisplaySize(60, 64)
      .setDepth(100).setVisible(false).play("questBlink");
    // 카메라를 분리하여 기존 1792×900 월드만 좌측에 축소합니다.
    const worldObjects = [...this.children.list];
    const worldSet = new Set(worldObjects);
    this.cameras.main.ignore(worldObjects);
    const view = ROOM_VIEW;
    this.roomCamera = this.cameras.add(view.x, view.y, view.width, view.height);
    this.roomCamera.setZoom(view.width / ROOM.w);
    this.roomCamera.centerOn(ROOM.x + ROOM.w / 2, ROOM.y + ROOM.h / 2);
    this.roomCamera.inputEnabled = false;

    this.guideId = null;
    this.hud = createRoomHUD(this, this.run, getScenario(this.run.scenarioId).title,
      id => this.navigateObject(id));
    this.roomCamera.ignore(this.children.list.filter(object => !worldSet.has(object)));
    this.hint = this.hud.hint;
    this.hint.setText("방 안을 이동하고 E키로 오브젝트를 조사하세요.");

    this.keys = this.input.keyboard.addKeys({
      up: "W",
      left: "A",
      down: "S",
      right: "D",
    });
    this.interact = (event) => {
      if (event.repeat || this.modalOpening || !this.nearest) return;
      const type = this.guideId === "telephone" && this.nearest.id === "smartphone"
        ? "telephone" : this.nearest.id;
      this.inspectObject(type);
    };
    this.updateQuestGuide();
    this.input.keyboard.on("keydown-E", this.interact);
    registerEscape(this, () => {
      this.player.body.setVelocity(0);
      openOverlay(this, { type: "pause" });
    });
    this.blur = () => {
      if (this.scene.isActive() && !this.modalOpening) {
        this.player.body.setVelocity(0);
        openOverlay(this, { type: "pause" });
      }
    };
    this.game.events.on(Phaser.Core.Events.BLUR, this.blur);
    this.game.events.on(Phaser.Core.Events.HIDDEN, this.blur);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      getGameAudio(this.game).setFootsteps(false);
      this.input.keyboard.off("keydown-E", this.interact);
      this.game.events.off(Phaser.Core.Events.BLUR, this.blur);
      this.game.events.off(Phaser.Core.Events.HIDDEN, this.blur);
    });
  }
  navigateObject(id) {
    if (this.modalOpening) return;
    if (this.run.sessionId && ["telephone", "notebook", "door"].includes(id)) {
      this.openRoomInvestigation(id, id === "telephone" ? "smartphone" : id);
      return;
    }
    this.guideId = id;
    this.hud.select(id);
    const target = id === "telephone" ? "smartphone" : id;
    if (this.nearest?.id === target) this.inspectObject(id);
  }
  inspectObject(type) {
    const target = type === "telephone" ? "smartphone" : type;
    if (this.modalOpening || this.nearest?.id !== target) return;
    // 서버 조사 화면이 실제 API와 연결될 때 항목별로 허용합니다.
    if (this.run.sessionId && !serverInvestigationEnabled(type)) {
      this.hint.setText("이 조사 화면의 서버 연동은 다음 단계에서 진행합니다.");
      return;
    }
    const locked = !this.run.sessionId && investigationLockReason(this.run, target);
    if (locked) { this.hint.setText(locked); return; }
    this.openRoomInvestigation(type, target);
  }
  openRoomInvestigation(type, target) {
    getGameAudio(this.game).interact(target);
    this.player.body.setVelocity(0);
    rememberOnce(this.run.investigatedObjects, target);
    this.guideId = null;
    this.updateQuestGuide();
    openOverlay(this, { type, scenarioId: this.run.scenarioId });
  }
  stopWalking() {
    getGameAudio(this.game).setFootsteps(false);
    if (this.hasWalkSprite) {
      updatePlayerWalk(this.player, this.walkDirection, false);
      syncPlayerBody(this.player);
    }
  }
  updateQuestGuide() {
    const id = this.guideId === "telephone" ? "smartphone" :
      (this.guideId ?? (this.run.sessionId ? null : initialGuideTarget(this.run)));
    const target = OBJECTS.find((object) => object.id === id);
    this.questBubble.setVisible(!!target);
    if (target) this.questBubble.setPosition(
      target.x, Math.max(ROOM.y + 40, target.y - target.h / 2 - 45),
    );
  }
  update(time, delta) {
    if (!this.player?.body || !this.keys || this.modalOpening) return;
    const direction = new Phaser.Math.Vector2(
      Number(this.keys.right.isDown) - Number(this.keys.left.isDown),
      Number(this.keys.down.isDown) - Number(this.keys.up.isDown),
    );
    const pose = playerFacing(direction.x, direction.y);
    this.walkDirection = walkDirection(direction.x, direction.y, this.walkDirection);
    if (!this.hasWalkSprite && pose && this.player.setTexture && this.textures.exists(pose.key)) {
      this.player.setTexture(pose.key, pose.frame ?? "__BASE").setFlipX(pose.flipX).setDisplaySize(pose.width, pose.height);
    }
    direction.normalize().scale(PLAYER.speed);
    const seconds = Math.min(delta, 100) / 1000;
    const next = moveWithCollisions(
      this.player,
      { x: direction.x * seconds, y: direction.y * seconds },
      visiblePlayerSize(this.player),
      ROOM,
      this.collisionRects,
    );
    const moving = Math.hypot(next.x - this.player.x, next.y - this.player.y) > 0.01 && direction.lengthSq() > 0;
    getGameAudio(this.game).setFootsteps(moving);
    this.player.setPosition(next.x, next.y);
    if (this.hasWalkSprite) updatePlayerWalk(this.player, this.walkDirection, moving);
    syncPlayerBody(this.player);
    this.run.playerPosition = { x: this.player.x, y: this.player.y };
    this.hud.update();
    this.nearest = nearestObject(this.player, OBJECTS, ROOM.interactionRange);
    const locked = this.nearest && !this.run.sessionId && investigationLockReason(this.run, this.nearest.id);
    const guide = this.guideId === "telephone" ? "smartphone" : this.guideId;
    this.hud.select(this.guideId ?? this.nearest?.id ?? (this.run.sessionId ? null : initialGuideTarget(this.run)));
    const nearbyType = this.guideId === "telephone" && this.nearest?.id === "smartphone"
      ? "telephone" : this.nearest?.id;
    const serverBlocked = this.run.sessionId && !serverInvestigationEnabled(nearbyType);
    this.eIcon.setVisible(!!this.nearest && !serverBlocked && !locked);
    this.updateQuestGuide();
    if (this.nearest && (!guide || guide === this.nearest.id)) {
      const x = this.nearest.x;
      const y = Math.max(ROOM.y + 40, this.nearest.y - this.nearest.h / 2 - 45);
      this.eIcon.setPosition(x, y);
      if (this.questBubble.visible && (guide ?? initialGuideTarget(this.run)) === this.nearest.id)
        this.questBubble.setX(x - 120);
      this.hint.setText(serverBlocked
        ? `${this.nearest.name} · 서버 조사 화면 연결 예정`
        : locked || `${this.nearest.name} · E키로 조사하기`);
    } else if (guide) {
      const target = OBJECTS.find(object => object.id === guide);
      this.hint.setText(`${this.guideId === "telephone" ? "전화기 (스마트폰)" : target?.name ?? "오브젝트"}에 접근하세요 · WASD 이동`);
    } else this.hint.setText("방 안을 이동하고 E키로 조사하세요 · ESC 일시정지");
  }
}

export class EndScene extends Phaser.Scene {
  constructor() {
    super("End");
  }
  create() {
    getGameAudio(this.game).stopBgm();
    this.modalOpening = false;
    background(this, "endBg");
    if (!this.textures.exists("endBg")) {
      label(this, 960, 420, "게임이 종료되었습니다.", 66, "#dfbd84");
      label(
        this,
        960,
        535,
        "다시하기를 누르면 메인화면으로 돌아갑니다.",
        29,
      );
    }
    button(
      this,
      "endRetry",
      (() => {
        const rect = exitLayout.scenes["game-end"].assets["retry-game.png"];
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, w: rect.width, h: rect.height };
      })(),
      "다시하기",
      () => {
        this.registry.remove("runData");
        this.scene.start("Main");
      },
    );
  }
}
