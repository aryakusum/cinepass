import * as THREE from '/vendor/three/three.module.js';

const FORMAT_PRESETS = {
  IMAX: {
    format: 'IMAX',
    rowsCount: 8,
    colsCount: 14,
    aislesAfter: [3, 11],
    seatPitchX: 0.84,
    aisleWidth: 0.72,
    rowStepY: 0.50,
    rowStepZ: 1.12,
    startZ: -3.2,
    screenRadius: 17,
    screenHeight: 5.8,
    screenArc: Math.PI * 0.34,
    screenZ: 6.2,
    screenY: 3.6,
    availableColor: 0x1e3a5f,
    aisleLightColor: 0x38bdf8,
    screenGlowColor: 0x7dd3fc,
    overviewRadius: 17.5,
    overviewTarget: [0, 2.0, -0.8],
    topRadius: 17.0
  },
  '4DX': {
    format: '4DX',
    rowsCount: 6,
    colsCount: 12,
    aislesAfter: [4, 8],
    seatPitchX: 0.86,
    aisleWidth: 0.78,
    rowStepY: 0.44,
    rowStepZ: 1.24,
    startZ: -2.2,
    screenRadius: 14.5,
    screenHeight: 4.5,
    screenArc: Math.PI * 0.30,
    screenZ: 5.6,
    screenY: 3.1,
    availableColor: 0x292524,
    aisleLightColor: 0xf97316,
    screenGlowColor: 0xfdba74,
    overviewRadius: 15.5,
    overviewTarget: [0, 1.6, -0.6],
    topRadius: 15.2
  },
  PREMIERE: {
    format: 'Premiere',
    rowsCount: 4,
    colsCount: 6,
    aislesAfter: [2, 4],
    seatPitchX: 1.18,
    aisleWidth: 0.86,
    rowStepY: 0.38,
    rowStepZ: 1.48,
    startZ: -1.6,
    screenRadius: 13.0,
    screenHeight: 4.0,
    screenArc: Math.PI * 0.27,
    screenZ: 5.4,
    screenY: 2.8,
    availableColor: 0x3b2d28,
    aisleLightColor: 0xd9a441,
    screenGlowColor: 0xfde68a,
    overviewRadius: 10.5,
    overviewTarget: [0, 1.3, -0.6],
    topRadius: 10.8
  },
  '2D': {
    format: '2D',
    rowsCount: 6,
    colsCount: 10,
    aislesAfter: [5],
    seatPitchX: 0.86,
    aisleWidth: 0.84,
    rowStepY: 0.42,
    rowStepZ: 1.15,
    startZ: -2.0,
    screenRadius: 14.0,
    screenHeight: 4.4,
    screenArc: Math.PI * 0.28,
    screenZ: 5.6,
    screenY: 3.1,
    availableColor: 0x2a2a34,
    aisleLightColor: 0xd9a441,
    screenGlowColor: 0xe5c787,
    overviewRadius: 13.5,
    overviewTarget: [0, 1.5, -0.8],
    topRadius: 13.2
  }
};

function resolvePreset(format) {
  const key = String(format || '2D').trim().toUpperCase();
  return FORMAT_PRESETS[key] || FORMAT_PRESETS['2D'];
}

export class CinemaSeat3D {
  constructor(container, { onSeatToggle, onHoverChange } = {}) {
    this.container = container;
    this.onSeatToggle = onSeatToggle || (() => {});
    this.onHoverChange = onHoverChange || (() => {});

    this.occupiedSet = new Set();
    this.selectedSet = new Set();
    this.seatGroups = new Map();
    this.pickableMeshes = [];
    this.hoveredSeatCode = null;
    this.rafId = null;
    this.isRunning = false;

    this.currentPreset = FORMAT_PRESETS['2D'];
    this.currentTitle = 'CINEPASS';

    this.cameraMode = 'overview';
    this.orbit = {
      theta: 0.36,
      phi: 1.06,
      radius: 13.5,
      target: new THREE.Vector3(0, 1.5, -0.8)
    };
    this.desiredOrbit = {
      theta: 0.36,
      phi: 1.06,
      radius: 13.5,
      target: new THREE.Vector3(0, 1.5, -0.8)
    };
    this.povTargetPos = null;
    this.povLookAt = new THREE.Vector3(0, 3.0, -8.2);

    this.pointerDown = false;
    this.lastPointer = { x: 0, y: 0 };
    this.dragMoved = 0;

    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2(-99, -99);

    this._initRenderer();
    this._initScene();
    this._bindEvents();
    this.configureStudio({ format: '2D', title: 'CINEPASS' });
    this.resize();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x09090b, 1);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x09090b, 0.022);

    const w = this.container.clientWidth || 640;
    const h = this.container.clientHeight || 360;
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 80);

    const ambient = new THREE.AmbientLight(0xd4d4d8, 0.78);
    this.scene.add(ambient);

    const overhead = new THREE.DirectionalLight(0xffffff, 1.05);
    overhead.position.set(5, 14, 7);
    this.scene.add(overhead);

    this.screenLight = new THREE.PointLight(0xe5c787, 2.5, 28, 1.3);
    this.screenLight.position.set(0, 3.4, -7.0);
    this.scene.add(this.screenLight);

    const rimLight = new THREE.DirectionalLight(0xe11d48, 0.32);
    rimLight.position.set(-6, 5, 10);
    this.scene.add(rimLight);

    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 1024;
    this.screenCanvas.height = 440;
    this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;

    this.studioGroup = new THREE.Group();
    this.scene.add(this.studioGroup);
  }

  _clearStudioGroup() {
    this.hoveredSeatCode = null;
    this.seatGroups.clear();
    this.pickableMeshes = [];

    const disposables = [];
    this.studioGroup.traverse((obj) => {
      if (obj.geometry) disposables.push(obj.geometry);
    });
    while (this.studioGroup.children.length > 0) {
      this.studioGroup.remove(this.studioGroup.children[0]);
    }
    disposables.forEach((g) => g.dispose());
  }

  configureStudio({ format = '2D', rowsCount, colsCount, title } = {}) {
    const preset = resolvePreset(format);
    this.currentPreset = {
      ...preset,
      rowsCount: rowsCount || preset.rowsCount,
      colsCount: colsCount || preset.colsCount
    };
    if (title) this.currentTitle = title;

    this._clearStudioGroup();

    this.materials = {
      available: new THREE.MeshStandardMaterial({
        color: this.currentPreset.availableColor,
        roughness: 0.62,
        metalness: 0.12
      }),
      hover: new THREE.MeshStandardMaterial({
        color: 0xd9a441,
        roughness: 0.4,
        metalness: 0.16,
        emissive: 0x3b2a0a
      }),
      selected: new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        roughness: 0.38,
        metalness: 0.14,
        emissive: 0x4c0519
      }),
      occupied: new THREE.MeshStandardMaterial({
        color: 0x16161b,
        roughness: 0.85,
        metalness: 0.05
      })
    };

    this.screenLight.color.setHex(this.currentPreset.screenGlowColor);

    this._buildAuditorium();
    this._buildScreen();
    this._buildSeats();
    this.setMovie(this.currentTitle, this.currentPreset.format);
    this.setCameraMode('overview');
  }

  _computeColX(colIdx) {
    const p = this.currentPreset;
    const mid = (p.colsCount + 1) / 2;
    let aisleShift = 0;
    const totalAisles = p.aislesAfter.length;

    let aislesBefore = 0;
    for (const a of p.aislesAfter) {
      if (colIdx > a) aislesBefore += 1;
    }
    aisleShift = (aislesBefore - totalAisles / 2) * p.aisleWidth;
    return (colIdx - mid) * p.seatPitchX + aisleShift;
  }

  _buildAuditorium() {
    const p = this.currentPreset;
    const totalWidth = Math.abs(this._computeColX(p.colsCount) - this._computeColX(1)) + 3.2;

    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0e0e12, roughness: 0.9, metalness: 0.05 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(totalWidth + 10, 30), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    this.studioGroup.add(floor);

    const stepMat = new THREE.MeshStandardMaterial({ color: 0x141419, roughness: 0.85 });
    const stripMat = new THREE.MeshBasicMaterial({ color: p.aisleLightColor });

    for (let rIdx = 0; rIdx < p.rowsCount; rIdx++) {
      const y = rIdx * p.rowStepY;
      const z = p.startZ + rIdx * p.rowStepZ;

      const riser = new THREE.Mesh(new THREE.BoxGeometry(totalWidth, p.rowStepY + y, p.rowStepZ - 0.04), stepMat);
      riser.position.set(0, (y - 0.05) / 2, z);
      this.studioGroup.add(riser);

      // Aisle strip lights next to each aisle gap
      for (const afterCol of p.aislesAfter) {
        const leftX = this._computeColX(afterCol);
        const rightX = this._computeColX(afterCol + 1);
        const aisleCenterX = (leftX + rightX) / 2;

        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, p.rowStepZ * 0.78), stripMat);
        strip.position.set(aisleCenterX, y + p.rowStepY * 0.52, z);
        this.studioGroup.add(strip);
      }
    }

    // Side walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x111115, roughness: 0.95 });
    const wallX = totalWidth / 2 + 0.8;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 9, 24), wallMat);
    leftWall.position.set(-wallX, 4.0, -1.0);
    this.studioGroup.add(leftWall);

    const rightWall = leftWall.clone();
    rightWall.position.x = wallX;
    this.studioGroup.add(rightWall);
  }

  _buildScreen() {
    const p = this.currentPreset;
    const screenGeo = new THREE.CylinderGeometry(
      p.screenRadius,
      p.screenRadius,
      p.screenHeight,
      48,
      1,
      true,
      Math.PI - p.screenArc / 2,
      p.screenArc
    );
    screenGeo.scale(-1, 1, 1);

    const screenMat = new THREE.MeshBasicMaterial({
      map: this.screenTexture,
      side: THREE.DoubleSide
    });
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(0, p.screenY, p.screenZ);
    this.studioGroup.add(screenMesh);

    const frameGeo = new THREE.CylinderGeometry(
      p.screenRadius + 0.07,
      p.screenRadius + 0.07,
      p.screenHeight + 0.25,
      48,
      1,
      true,
      Math.PI - (p.screenArc + 0.02) / 2,
      p.screenArc + 0.02
    );
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x18181d, roughness: 0.6, side: THREE.DoubleSide });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.position.copy(screenMesh.position);
    this.studioGroup.add(frameMesh);

    this.povLookAt.set(0, p.screenY, p.screenZ - p.screenRadius);
  }

  setMovie(title, format = '2D') {
    this.currentTitle = title || 'CINEPASS';
    const ctx = this.screenCanvas.getContext('2d');
    const w = this.screenCanvas.width;
    const h = this.screenCanvas.height;

    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (String(format).toUpperCase() === 'IMAX') {
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.5, '#1e293b');
      grad.addColorStop(1, '#090d16');
    } else if (String(format).toUpperCase() === '4DX') {
      grad.addColorStop(0, '#1c120d');
      grad.addColorStop(0.5, '#2b1810');
      grad.addColorStop(1, '#120d0b');
    } else if (String(format).toUpperCase() === 'PREMIERE') {
      grad.addColorStop(0, '#1c1917');
      grad.addColorStop(0.5, '#292118');
      grad.addColorStop(1, '#12100e');
    } else {
      grad.addColorStop(0, '#18181f');
      grad.addColorStop(0.5, '#22151b');
      grad.addColorStop(1, '#121217');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(217, 164, 65, 0.35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    ctx.fillStyle = '#D9A441';
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `LAYAR ${String(format).toUpperCase()} • ${this.currentPreset.rowsCount * this.currentPreset.colsCount} KURSI`,
      w / 2,
      130
    );

    ctx.fillStyle = '#F5F5F7';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(String(this.currentTitle).slice(0, 32), w / 2, 235);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '24px sans-serif';
    ctx.fillText('Klik kursi atau pilih "Lihat dari Kursi" untuk cek sudut pandang layar', w / 2, 310);

    this.screenTexture.needsUpdate = true;
  }

  _buildSeats() {
    const p = this.currentPreset;
    const isPremiere = p.format === 'Premiere';
    const is4dx = p.format === '4DX';

    const seatWidth = isPremiere ? 0.88 : 0.64;
    const cushionDepth = isPremiere ? 0.72 : 0.56;
    const backHeight = is4dx ? 0.76 : isPremiere ? 0.70 : 0.66;

    const cushionGeo = new THREE.BoxGeometry(seatWidth, 0.16, cushionDepth);
    const backGeo = new THREE.BoxGeometry(seatWidth, backHeight, 0.14);
    const armGeo = new THREE.BoxGeometry(isPremiere ? 0.11 : 0.08, 0.28, cushionDepth * 0.9);
    const footrestGeo = isPremiere ? new THREE.BoxGeometry(seatWidth * 0.85, 0.10, 0.32) : null;

    const podMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, metalness: 0.45, roughness: 0.5 });
    const podTrimMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const tableMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.4 });
    const tableTopMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.5, roughness: 0.3 });

    for (let rIdx = 0; rIdx < p.rowsCount; rIdx++) {
      const rowLabel = String.fromCharCode(65 + rIdx);
      const baseY = rIdx * p.rowStepY + 0.28;
      const baseZ = p.startZ + rIdx * p.rowStepZ;

      // 4DX hydraulic motion pod platforms (3 pods of 4 seats per row)
      if (is4dx) {
        [
          [1, 4],
          [5, 8],
          [9, 12]
        ].forEach(([cStart, cEnd]) => {
          const x1 = this._computeColX(cStart);
          const x2 = this._computeColX(cEnd);
          const podW = Math.abs(x2 - x1) + 0.92;
          const podCenter = (x1 + x2) / 2;

          const podBase = new THREE.Mesh(new THREE.BoxGeometry(podW, 0.12, 0.82), podMat);
          podBase.position.set(podCenter, baseY - 0.02, baseZ + 0.05);
          this.studioGroup.add(podBase);

          const podTrim = new THREE.Mesh(new THREE.BoxGeometry(podW, 0.03, 0.04), podTrimMat);
          podTrim.position.set(podCenter, baseY + 0.04, baseZ - 0.36);
          this.studioGroup.add(podTrim);
        });
      }

      // Premiere side tables between couple pairs (1-2, 3-4, 5-6)
      if (isPremiere) {
        [
          [1, 2],
          [3, 4],
          [5, 6]
        ].forEach(([c1, c2]) => {
          const midX = (this._computeColX(c1) + this._computeColX(c2)) / 2;
          const tableBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.36, 12), tableMat);
          tableBase.position.set(midX, baseY + 0.18, baseZ - 0.12);
          this.studioGroup.add(tableBase);

          const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 12), tableTopMat);
          tableTop.position.set(midX, baseY + 0.37, baseZ - 0.12);
          this.studioGroup.add(tableTop);
        });
      }

      for (let c = 1; c <= p.colsCount; c++) {
        const seatCode = `${rowLabel}${c}`;
        const x = this._computeColX(c);

        const group = new THREE.Group();
        group.position.set(x, is4dx ? baseY + 0.08 : baseY, baseZ);
        group.userData = {
          seatCode,
          baseY: is4dx ? baseY + 0.08 : baseY,
          status: 'available'
        };

        const cushion = new THREE.Mesh(cushionGeo, this.materials.available);
        cushion.position.set(0, 0.08, 0);

        const backrest = new THREE.Mesh(backGeo, this.materials.available);
        backrest.position.set(0, backHeight * 0.56 + 0.06, cushionDepth * 0.39);
        backrest.rotation.x = isPremiere ? 0.2 : 0.12;

        const armOffset = seatWidth / 2 + 0.03;
        const armL = new THREE.Mesh(armGeo, this.materials.available);
        armL.position.set(-armOffset, 0.22, 0.02);

        const armR = new THREE.Mesh(armGeo, this.materials.available);
        armR.position.set(armOffset, 0.22, 0.02);

        const parts = [cushion, backrest, armL, armR];
        if (footrestGeo) {
          const foot = new THREE.Mesh(footrestGeo, this.materials.available);
          foot.position.set(0, 0.06, -cushionDepth * 0.62);
          foot.rotation.x = -0.18;
          parts.push(foot);
        }

        parts.forEach((part) => {
          part.userData.seatCode = seatCode;
          this.pickableMeshes.push(part);
        });

        group.add(...parts);
        this.studioGroup.add(group);
        this.seatGroups.set(seatCode, group);
      }
    }
  }

  updateSeats(occupiedSeats = [], selectedSeats = []) {
    this.occupiedSet = new Set(occupiedSeats);
    this.selectedSet = new Set(selectedSeats);

    for (const [code, group] of this.seatGroups.entries()) {
      let status = 'available';
      if (this.occupiedSet.has(code)) status = 'occupied';
      else if (this.selectedSet.has(code)) status = 'selected';

      group.userData.status = status;
      this._applySeatAppearance(group, status === 'available' && this.hoveredSeatCode === code ? 'hover' : status);
    }
  }

  _applySeatAppearance(group, visualState) {
    const mat = this.materials[visualState] || this.materials.available;
    group.children.forEach((mesh) => {
      mesh.material = mat;
    });
  }

  setCameraMode(mode, focusSeatCode = null) {
    const p = this.currentPreset;
    this.cameraMode = mode;

    if (mode === 'overview') {
      this.povTargetPos = null;
      this.desiredOrbit.theta = 0.36;
      this.desiredOrbit.phi = 1.04;
      this.desiredOrbit.radius = p.overviewRadius;
      this.desiredOrbit.target.set(...p.overviewTarget);
    } else if (mode === 'top') {
      this.povTargetPos = null;
      this.desiredOrbit.theta = 0.0;
      this.desiredOrbit.phi = 0.42;
      this.desiredOrbit.radius = p.topRadius;
      this.desiredOrbit.target.set(0, 1.0, 0.6);
    } else if (mode === 'pov') {
      const code = focusSeatCode || [...this.selectedSet].pop() || 'B3';
      const group = this.seatGroups.get(code);
      if (group) {
        this.povTargetPos = new THREE.Vector3(
          group.position.x,
          group.userData.baseY + 0.94,
          group.position.z - 0.1
        );
        this.povLookAt.set(0, p.screenY, p.screenZ - p.screenRadius);
      }
    }
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    this._onPointerDown = (e) => {
      this.pointerDown = true;
      this.dragMoved = 0;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    };

    this._onPointerMove = (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.pointerDown) {
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        this.dragMoved += Math.hypot(dx, dy);
        this.lastPointer = { x: e.clientX, y: e.clientY };

        if (this.cameraMode === 'pov') {
          this.cameraMode = 'overview';
          this.povTargetPos = null;
        }
        this.desiredOrbit.theta = THREE.MathUtils.clamp(this.desiredOrbit.theta - dx * 0.006, -1.25, 1.25);
        this.desiredOrbit.phi = THREE.MathUtils.clamp(this.desiredOrbit.phi - dy * 0.005, 0.34, 1.42);
      } else {
        this._updateHover(e.clientX - rect.left, e.clientY - rect.top);
      }
    };

    this._onPointerUp = (e) => {
      if (!this.pointerDown) return;
      this.pointerDown = false;

      if (this.dragMoved < 6) {
        const rect = dom.getBoundingClientRect();
        this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        const hitCode = this._raycastSeat();
        if (hitCode) {
          const group = this.seatGroups.get(hitCode);
          if (group && group.userData.status !== 'occupied') {
            this.onSeatToggle(hitCode);
          }
        }
      }
    };

    this._onWheel = (e) => {
      e.preventDefault();
      if (this.cameraMode === 'pov') {
        this.cameraMode = 'overview';
        this.povTargetPos = null;
      }
      this.desiredOrbit.radius = THREE.MathUtils.clamp(this.desiredOrbit.radius + e.deltaY * 0.008, 6.0, 23.0);
    };

    this._onPointerLeave = () => {
      this.pointerDown = false;
      this._clearHover();
    };

    dom.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('wheel', this._onWheel, { passive: false });
    dom.addEventListener('pointerleave', this._onPointerLeave);
  }

  _raycastSeat() {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
    if (hits.length === 0) return null;
    return hits[0].object.userData.seatCode || null;
  }

  _updateHover(localX, localY) {
    const hitCode = this._raycastSeat();
    if (hitCode === this.hoveredSeatCode) {
      if (hitCode) {
        const group = this.seatGroups.get(hitCode);
        this.onHoverChange({ code: hitCode, status: group.userData.status, x: localX, y: localY });
      }
      return;
    }

    if (this.hoveredSeatCode) {
      const prev = this.seatGroups.get(this.hoveredSeatCode);
      if (prev) this._applySeatAppearance(prev, prev.userData.status);
    }

    this.hoveredSeatCode = hitCode;
    if (hitCode) {
      const curr = this.seatGroups.get(hitCode);
      if (curr && curr.userData.status === 'available') {
        this._applySeatAppearance(curr, 'hover');
      }
      this.renderer.domElement.style.cursor = curr?.userData.status === 'occupied' ? 'not-allowed' : 'pointer';
      this.onHoverChange({ code: hitCode, status: curr.userData.status, x: localX, y: localY });
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      this.onHoverChange(null);
    }
  }

  _clearHover() {
    if (this.hoveredSeatCode) {
      const prev = this.seatGroups.get(this.hoveredSeatCode);
      if (prev) this._applySeatAppearance(prev, prev.userData.status);
      this.hoveredSeatCode = null;
    }
    this.onHoverChange(null);
  }

  resize() {
    const w = this.container.clientWidth || 640;
    const h = this.container.clientHeight || 360;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.resize();
    const animate = () => {
      if (!this.isRunning) return;
      this._tick();
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(animate);
    };
    this.rafId = requestAnimationFrame(animate);
  }

  stop() {
    this.isRunning = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _tick() {
    if (this.cameraMode === 'pov' && this.povTargetPos) {
      this.camera.position.lerp(this.povTargetPos, 0.12);
      this.orbit.target.lerp(this.povLookAt, 0.12);
      this.camera.lookAt(this.orbit.target);
    } else {
      this.orbit.theta = THREE.MathUtils.lerp(this.orbit.theta, this.desiredOrbit.theta, 0.12);
      this.orbit.phi = THREE.MathUtils.lerp(this.orbit.phi, this.desiredOrbit.phi, 0.12);
      this.orbit.radius = THREE.MathUtils.lerp(this.orbit.radius, this.desiredOrbit.radius, 0.12);
      this.orbit.target.lerp(this.desiredOrbit.target, 0.12);

      const sinPhi = Math.sin(this.orbit.phi);
      this.camera.position.set(
        this.orbit.target.x + this.orbit.radius * sinPhi * Math.sin(this.orbit.theta),
        this.orbit.target.y + this.orbit.radius * Math.cos(this.orbit.phi),
        this.orbit.target.z + this.orbit.radius * sinPhi * Math.cos(this.orbit.theta)
      );
      this.camera.lookAt(this.orbit.target);
    }

    for (const group of this.seatGroups.values()) {
      const targetY = group.userData.status === 'selected' ? group.userData.baseY + 0.11 : group.userData.baseY;
      group.position.y = THREE.MathUtils.lerp(group.position.y, targetY, 0.18);
    }
  }

  dispose() {
    this.stop();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    dom.removeEventListener('wheel', this._onWheel);
    dom.removeEventListener('pointerleave', this._onPointerLeave);
    this._clearStudioGroup();
    this.renderer.dispose();
  }
}
