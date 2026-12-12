import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import gsap from 'gsap'
import { Flame, Focus, Lightbulb, Maximize2, RotateCcw, Snowflake, Sun, Wind, ZoomIn, ZoomOut } from 'lucide-react'

function thermalColorRGB(tempC) {
  // Cool Blue (18C) -> Ideal Soft Cyan/Gold (23.5C) -> Warm Orange (26.5C) -> Hot Red (30C+)
  const t = Math.max(0, Math.min(1, (tempC - 18.5) / 11.5))
  const stops = [
    [0.0, new THREE.Color('#2563eb')],
    [0.32, new THREE.Color('#38bdf8')],
    [0.52, new THREE.Color('#eab308')],
    [0.75, new THREE.Color('#f97316')],
    [1.0, new THREE.Color('#ef4444')],
  ]
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i]
    const [t1, c1] = stops[i + 1]
    if (t >= t0 && t <= t1) {
      return c0.clone().lerp(c1, (t - t0) / (t1 - t0))
    }
  }
  return stops[stops.length - 1][1].clone()
}

function makeSolarTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#0c213d'
  ctx.fillRect(0, 0, 256, 256)
  ctx.strokeStyle = 'rgba(148, 197, 240, 0.45)'
  ctx.lineWidth = 2
  for (let i = 0; i <= 256; i += 32) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i, 256)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i)
    ctx.lineTo(256, i)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makePlazaTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#111822'
  ctx.fillRect(0, 0, 512, 512)
  ctx.strokeStyle = 'rgba(123, 179, 224, 0.08)'
  ctx.lineWidth = 1.5
  for (let i = 0; i <= 512; i += 48) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i, 512)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i)
    ctx.lineTo(512, i)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 3)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeWoodFloorTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#4e3e30'
  ctx.fillRect(0, 0, 256, 256)
  ctx.strokeStyle = 'rgba(28, 20, 14, 0.35)'
  ctx.lineWidth = 1.5
  for (let y = 0; y < 256; y += 16) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(256, y)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 2)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createIndoorPlant(x, y, z) {
  const grp = new THREE.Group()
  grp.position.set(x, y, z)
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.12, 0.3, 12),
    new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.7 })
  )
  pot.position.y = 0.15
  grp.add(pot)

  const stemMat = new THREE.MeshStandardMaterial({ color: '#3f2e21' })
  const leafMat = new THREE.MeshStandardMaterial({ color: '#3b6e45', roughness: 0.75 })
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.42, 8), stemMat)
  stem.position.y = 0.42
  grp.add(stem)

  const leafPos = [
    [0, 0.65, 0, 0.16],
    [-0.12, 0.56, 0.08, 0.13],
    [0.12, 0.58, -0.06, 0.13],
    [0.05, 0.72, 0.09, 0.11],
  ]
  leafPos.forEach(([lx, ly, lz, r]) => {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), leafMat)
    leaf.scale.set(1.2, 0.65, 0.9)
    leaf.position.set(lx, ly, lz)
    grp.add(leaf)
  })
  return grp
}

function createErgonomicChair(x, y, z, rotY = 0) {
  const grp = new THREE.Group()
  grp.position.set(x, y, z)
  grp.rotation.y = rotY
  const darkMat = new THREE.MeshStandardMaterial({ color: '#1a202c', roughness: 0.65 })
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.8, roughness: 0.25 })

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.03, 10), chromeMat)
  base.position.y = 0.03
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8), chromeMat)
  stem.position.y = 0.17
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.28), darkMat)
  seat.position.y = 0.32
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.045), darkMat)
  back.position.set(0, 0.52, -0.12)
  back.rotation.x = -0.1
  grp.add(base, stem, seat, back)
  return grp
}

function createOccupantSilhouette(x, y, z) {
  const grp = new THREE.Group()
  grp.position.set(x, y, z)
  const mat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.75 })
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.42, 10), mat)
  torso.position.y = 0.55
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), mat)
  head.position.y = 0.85
  grp.add(torso, head)
  return grp
}

export default function ThreeBuildingTwin({
  buildingMeta,
  baseline,
  optimised,
  occupancyPct,
  theme = 'dark',
  compact = false,
}) {
  const mountRef = useRef(null)
  const objsRef = useRef(null)
  const lineRefs = useRef({ solar: null, ahu: null, light: null, plant: null })
  const badgeRefs = useRef({ solar: null, ahu: null, light: null, plant: null })

  const [viewMode, setViewMode] = useState('baseline')
  const [thermalOverlay, setThermalOverlay] = useState(true)
  const [selectedZone, setSelectedZone] = useState(null)
  const [autoSpin, setAutoSpin] = useState(true)
  const [activePreset, setActivePreset] = useState('overview')

  const active = viewMode === 'optimised' && optimised ? optimised : baseline
  const totalFloors = Math.max(4, Number(buildingMeta?.number_of_floors || 12))

  const zoneCards = useMemo(() => {
    if (!active) return {}
    const temp = Number(active.indoor_temp_c || 23.5)
    const co2 = Math.round(Number(active.co2_ppm || 750))
    const hvac = Number(active.hvac_load_kw || 220)
    const light = Number(active.lighting_load_kw || 90)
    const occ = Math.round(Number(occupancyPct || 65))
    const isOpt = viewMode === 'optimised' && Boolean(optimised)

    return {
      level3: {
        title: `Upper Office Zone (F${Math.max(3, Math.round(totalFloors * 0.75))}–F${totalFloors})`,
        temp: Number((temp + (isOpt ? 0.3 : 1.7)).toFixed(1)),
        co2: Math.round(co2 * 0.96),
        kw: (hvac * 0.34 + light * 0.34).toFixed(1),
        occ,
      },
      level2: {
        title: `Mid Workspace & Conference (F${Math.max(2, Math.round(totalFloors * 0.4))}–F${Math.max(3, Math.round(totalFloors * 0.74))})`,
        temp: Number((temp + (isOpt ? 0.1 : 0.8)).toFixed(1)),
        co2: Math.round(co2 * 1.06),
        kw: (hvac * 0.36 + light * 0.36).toFixed(1),
        occ,
      },
      level1: {
        title: `Lower Office & Reception (F1–F${Math.max(2, Math.round(totalFloors * 0.39))})`,
        temp: Number((temp - (isOpt ? 0.2 : 0.9)).toFixed(1)),
        co2: Math.round(co2 * 0.9),
        kw: (hvac * 0.3 + light * 0.3).toFixed(1),
        occ,
      },
      plant: {
        title: 'Ground HVAC Chiller Plant',
        temp: Number((temp - 6.5).toFixed(1)),
        co2: Math.round(co2 * 0.75),
        kw: hvac.toFixed(1),
        occ: 10,
      },
    }
  }, [active, viewMode, optimised, totalFloors, occupancyPct])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const width = container.clientWidth || 720
    const height = container.clientHeight || (compact ? 420 : 545)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 150)
    camera.position.set(11.6, 7.6, 13.9)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.18
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.target.set(0.3, 4.0, 0)
    controls.minDistance = 4.0
    controls.maxDistance = 28
    controls.maxPolarAngle = Math.PI * 0.49

    const hemiLight = new THREE.HemisphereLight('#f5e5c0', '#181a1c', 1.8)
    scene.add(hemiLight)
    const moonKey = new THREE.DirectionalLight('#fff2d6', 2.0)
    moonKey.position.set(-10, 20, 16)
    scene.add(moonKey)
    const rim = new THREE.DirectionalLight('#f5b942', 1.0)
    rim.position.set(14, 12, -10)
    scene.add(rim)

    const root = new THREE.Group()
    scene.add(root)

    // Architectural Stone Plaza (NO cartoon trees on roof, clean plaza perimeter only!)
    const plazaMat = new THREE.MeshStandardMaterial({
      map: makePlazaTexture(),
      roughness: 0.42,
      metalness: 0.18,
    })
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.28, 11.5), plazaMat)
    plaza.position.set(0.4, -0.14, 0)
    root.add(plaza)

    // Warm Dusk Bollards
    const bollardMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.6 })
    const glowBulbMat = new THREE.MeshBasicMaterial({ color: '#ffd996' })
    const bollardCoords = [[-4.8, 3.8], [4.9, 3.8], [-4.8, -3.5], [5.4, 0.2]]
    bollardCoords.forEach(([bx, bz]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.62, 10), bollardMat)
      post.position.set(bx, 0.31, bz)
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 10), glowBulbMat)
      cap.position.set(bx, 0.56, bz)
      root.add(post, cap)
    })

    const steelMat = new THREE.MeshStandardMaterial({ color: '#1e2733', roughness: 0.38, metalness: 0.72 })
    const slabMat = new THREE.MeshStandardMaterial({ color: '#2b3646', roughness: 0.48, metalness: 0.45 })
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#a8d1f0',
      transparent: true,
      opacity: 0.14,
      roughness: 0.08,
      metalness: 0.2,
      depthWrite: false,
    })

    const buildingW = 7.6
    const buildingD = 4.9
    const stairW = 1.5
    const levelHeight = 1.98
    const warmPointLights = []
    const zoneHitTargets = []
    const thermalZoneMats = {}
    const occupantSilhouettes = []

    // Ground Floor MEP Plant Room (y: 0 .. 1.98)
    const plantSlab = new THREE.Mesh(new THREE.BoxGeometry(buildingW + stairW + 0.35, 0.2, buildingD + 0.35), slabMat)
    plantSlab.position.set(0.68, 0.1, 0)
    root.add(plantSlab)

    // Mechanical Floor Safety Pad
    const mechPad = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.04, 3.6),
      new THREE.MeshStandardMaterial({ color: '#263240', roughness: 0.75 })
    )
    mechPad.position.set(-0.2, 0.21, 0)
    root.add(mechPad)

    // Twin Detailed Blue Chillers + End-Bells + Header Piping + Control Cabinet
    const chillerMat = new THREE.MeshStandardMaterial({ color: '#1b78bd', roughness: 0.26, metalness: 0.58 })
    const metalMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.32, metalness: 0.78 })
    const pipeBlueMat = new THREE.MeshStandardMaterial({ color: '#2b95d6', roughness: 0.3, metalness: 0.5 })
    const copperMat = new THREE.MeshStandardMaterial({ color: '#c27849', roughness: 0.35, metalness: 0.65 })

    const chillerZ = [-0.95, 0.95]
    chillerZ.forEach((cz) => {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.3, 20), chillerMat)
      barrel.rotation.z = Math.PI / 2
      barrel.position.set(-0.35, 0.78, cz)
      root.add(barrel)

      // End bell caps + pressure collar
      const endBell = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), chillerMat)
      endBell.scale.set(0.45, 1, 1)
      endBell.position.set(-1.5, 0.78, cz)
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.82, 16), metalMat)
      motor.rotation.z = Math.PI / 2
      motor.position.set(1.1, 0.82, cz)
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 12), new THREE.MeshBasicMaterial({ color: '#e2e8f0' }))
      dial.rotation.x = Math.PI / 2
      dial.position.set(-0.4, 1.24, cz + 0.15)
      root.add(endBell, motor, dial)

      const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 0.7), steelMat)
      leg1.position.set(-1.15, 0.38, cz)
      const leg2 = leg1.clone()
      leg2.position.x = 0.45
      root.add(leg1, leg2)
    })

    // Overhead Chilled-Water & Copper Refrigerant Headers
    const headerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.8, 12), pipeBlueMat)
    headerPipe.rotation.x = Math.PI / 2
    headerPipe.position.set(0.75, 1.4, 0)
    const riserPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.6, 12), copperMat)
    riserPipe.position.set(1.4, 1.0, -0.5)
    root.add(headerPipe, riserPipe)

    // BMS Switchgear Cabinet with Glowing Status Strip
    const panelCab = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.42, 1.15), metalMat)
    panelCab.position.set(-2.5, 0.9, -0.45)
    const cabLed = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.45), new THREE.MeshBasicMaterial({ color: '#34d399' }))
    cabLed.position.set(-2.1, 1.22, -0.45)
    root.add(panelCab, cabLed)

    const plantLight = new THREE.PointLight('#cde9ff', 15.0, 9.5, 1.4)
    plantLight.position.set(0, 1.6, 0.5)
    root.add(plantLight)

    // Ground Floor Thermal Volume + Hitbox
    const plantThermMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.16, depthWrite: false })
    thermalZoneMats.plant = plantThermMat
    const plantThermBox = new THREE.Mesh(new THREE.BoxGeometry(buildingW - 0.1, levelHeight - 0.22, buildingD - 0.1), plantThermMat)
    plantThermBox.position.set(0, levelHeight * 0.5, 0)
    root.add(plantThermBox)

    const plantHit = new THREE.Mesh(
      new THREE.BoxGeometry(buildingW, levelHeight, buildingD),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    )
    plantHit.position.set(0, levelHeight * 0.5, 0)
    plantHit.userData = { zoneKey: 'plant', yCenter: levelHeight * 0.5 }
    root.add(plantHit)
    zoneHitTargets.push(plantHit)

    // 3 Realistic Warm-Lit Glass Office Floors (Levels 1, 2, 3)
    const woodTex = makeWoodFloorTexture()
    const floorWoodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.68 })
    const deskTopMat = new THREE.MeshStandardMaterial({ color: '#9c7f63', roughness: 0.55 })
    const rugMat = new THREE.MeshStandardMaterial({ color: '#1e2d3b', roughness: 0.95 })
    const credenzaMat = new THREE.MeshStandardMaterial({ color: '#332922', roughness: 0.65 })
    const partitionGlassMat = new THREE.MeshPhysicalMaterial({ color: '#b7d4e8', transparent: true, opacity: 0.24, roughness: 0.1 })

    for (let lvl = 1; lvl <= 3; lvl++) {
      const baseY = lvl * levelHeight

      // Structural Slab + Finished Wood Interior Deck
      const floorSlab = new THREE.Mesh(new THREE.BoxGeometry(buildingW + stairW + 0.35, 0.22, buildingD + 0.35), slabMat)
      floorSlab.position.set(0.68, baseY, 0)
      const woodDeck = new THREE.Mesh(new THREE.BoxGeometry(buildingW - 0.18, 0.03, buildingD - 0.18), floorWoodMat)
      woodDeck.position.set(0, baseY + 0.12, 0)
      root.add(floorSlab, woodDeck)

      // Thermal Heatmap Tint Volume (Red <-> Blue overlay toggleable!)
      const thermMat = new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.18, depthWrite: false })
      thermalZoneMats[`level${lvl}`] = thermMat
      const thermBox = new THREE.Mesh(new THREE.BoxGeometry(buildingW - 0.12, levelHeight - 0.24, buildingD - 0.12), thermMat)
      thermBox.position.set(0, baseY + levelHeight * 0.5, 0)
      root.add(thermBox)

      // Suspended Linear LED Pendant Light Fixtures
      const ceilMat = new THREE.MeshBasicMaterial({ color: '#ffe5b8' })
      const pendPositions = [-1.85, 0.95, 2.35]
      pendPositions.forEach((px) => {
        const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 2.7), ceilMat)
        fixture.position.set(px, baseY + levelHeight - 0.22, 0)
        root.add(fixture)
      })

      const warmPt = new THREE.PointLight('#ffd296', 22.0, 11.5, 1.35)
      warmPt.position.set(0, baseY + levelHeight * 0.72, 0.45)
      root.add(warmPt)
      warmPointLights.push(warmPt)

      const backGlowWall = new THREE.Mesh(
        new THREE.PlaneGeometry(buildingW - 0.3, levelHeight - 0.28),
        new THREE.MeshStandardMaterial({ color: '#45382b', emissive: '#6e4e2a', emissiveIntensity: 0.36, roughness: 0.85 })
      )
      backGlowWall.position.set(0, baseY + levelHeight * 0.5, -buildingD / 2 + 0.14)
      root.add(backGlowWall)

      // Credenza / Storage Cabinets along Back Wall
      const cabinet = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 0.45), credenzaMat)
      cabinet.position.set(-1.6, baseY + 0.48, -buildingD / 2 + 0.42)
      root.add(cabinet)

      // Framed Glass Meeting Room Partition + Door Frame
      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.04, levelHeight - 0.24, buildingD - 0.35), partitionGlassMat)
      divider.position.set(-0.2, baseY + levelHeight * 0.5, 0)
      const divFrame = new THREE.Mesh(new THREE.BoxGeometry(0.07, levelHeight - 0.24, 0.07), steelMat)
      divFrame.position.set(-0.2, baseY + levelHeight * 0.5, buildingD / 2 - 0.2)
      root.add(divider, divFrame)

      // Conference Room Rug + Long Oak Table + 6 Ergonomic Chairs
      const rug = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.02, 2.2), rugMat)
      rug.position.set(-1.95, baseY + 0.14, 0.25)
      const confTable = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.06, 1.15), deskTopMat)
      confTable.position.set(-1.95, baseY + 0.54, 0.25)
      const tLeg = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.42, 0.42), steelMat)
      tLeg.position.set(-1.95, baseY + 0.33, 0.25)
      root.add(rug, confTable, tLeg)

      const chairSpecs = [
        [-2.55, 1.0, 0], [-1.95, 1.0, 0], [-1.35, 1.0, 0],
        [-2.55, -0.5, Math.PI], [-1.95, -0.5, Math.PI], [-1.35, -0.5, Math.PI],
      ]
      chairSpecs.forEach(([chx, chz, rot]) => {
        root.add(createErgonomicChair(chx, baseY + 0.13, chz, rot))
      })

      // Open Workspace Dual-Monitor Desks + Chairs + Occupants (scaled by occupancy!)
      const deskXs = [0.95, 2.35]
      deskXs.forEach((dx, dIdx) => {
        const desk = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.055, 2.2), deskTopMat)
        desk.position.set(dx, baseY + 0.52, -0.05)
        const legA = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.4, 0.06), steelMat)
        legA.position.set(dx, baseY + 0.32, 0.95)
        const legB = legA.clone()
        legB.position.z = -1.05
        root.add(desk, legA, legB)

        const monZs = [-0.55, 0.45]
        monZs.forEach((mz, mIdx) => {
          const stand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.06), steelMat)
          stand.position.set(dx, baseY + 0.62, mz)
          const screen = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.48), new THREE.MeshBasicMaterial({ color: '#9cd6ff' }))
          screen.position.set(dx, baseY + 0.78, mz)
          root.add(stand, screen)
          root.add(createErgonomicChair(dx + 0.48, baseY + 0.13, mz, -Math.PI / 2))

          const occ = createOccupantSilhouette(dx + 0.46, baseY + 0.13, mz)
          occ.userData = { slotIndex: (lvl - 1) * 4 + dIdx * 2 + mIdx }
          root.add(occ)
          occupantSilhouettes.push(occ)
        })
      })

      // Indoor Plants in Ceramic Pots
      root.add(createIndoorPlant(3.18, baseY + 0.13, 1.72))
      root.add(createIndoorPlant(-3.25, baseY + 0.13, -1.75))

      const hitBox = new THREE.Mesh(
        new THREE.BoxGeometry(buildingW, levelHeight, buildingD),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      )
      hitBox.position.set(0, baseY + levelHeight * 0.5, 0)
      hitBox.userData = { zoneKey: `level${lvl}`, yCenter: baseY + levelHeight * 0.5 }
      root.add(hitBox)
      zoneHitTargets.push(hitBox)
    }

    // Realistic Multi-Step Architectural Staircase Wing on Right (Ground -> Roof)
    const stairCenterX = buildingW / 2 + stairW / 2 + 0.06
    const stepMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.45 })
    const railMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85, roughness: 0.2 })
    for (let lvl = 0; lvl <= 3; lvl++) {
      const yBase = lvl * levelHeight + 0.16
      const dir = lvl % 2 === 0 ? 1 : -1
      const numSteps = 8
      for (let s = 0; s < numSteps; s++) {
        const frac = s / (numSteps - 1)
        const tread = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.055, 0.24), stepMat)
        tread.position.set(stairCenterX, yBase + frac * (levelHeight - 0.2), dir * (-0.95 + frac * 1.9))
        root.add(tread)
      }
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.55, 8), railMat)
      rail.position.set(stairCenterX - 0.34, yBase + levelHeight * 0.5 + 0.38, 0)
      rail.rotation.x = dir * 0.72
      root.add(rail)
    }

    // Roof Slab + Clean Architectural Parapet (NO rooftop trees!)
    const roofY = 4 * levelHeight
    const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(buildingW + stairW + 0.38, 0.28, buildingD + 0.38), slabMat)
    roofSlab.position.set(0.68, roofY, 0)
    root.add(roofSlab)

    // Rooftop Parapet Trim
    const parapetH = 0.28
    const pFront = new THREE.Mesh(new THREE.BoxGeometry(buildingW + stairW + 0.38, parapetH, 0.1), slabMat)
    pFront.position.set(0.68, roofY + parapetH / 2 + 0.1, buildingD / 2 + 0.14)
    const pBack = pFront.clone()
    pBack.position.z = -buildingD / 2 - 0.14
    root.add(pFront, pBack)

    // Perimeter Steel Columns & Mullions
    for (let mx = -buildingW / 2; mx <= buildingW / 2 + stairW; mx += 1.2) {
      const colF = new THREE.Mesh(new THREE.BoxGeometry(0.085, roofY, 0.085), steelMat)
      colF.position.set(mx, roofY / 2, buildingD / 2)
      const colB = colF.clone()
      colB.position.z = -buildingD / 2
      root.add(colF, colB)
    }
    for (let mz = -buildingD / 2; mz <= buildingD / 2; mz += 1.2) {
      const colL = new THREE.Mesh(new THREE.BoxGeometry(0.085, roofY, 0.085), steelMat)
      colL.position.set(-buildingW / 2, roofY / 2, mz)
      const colR = colL.clone()
      colR.position.x = buildingW / 2 + stairW
      root.add(colL, colR)
    }

    const glassFront = new THREE.Mesh(new THREE.PlaneGeometry(buildingW + stairW, roofY), glassMat)
    glassFront.position.set(stairW / 2, roofY / 2, buildingD / 2 + 0.02)
    const glassBack = glassFront.clone()
    glassBack.rotation.y = Math.PI
    glassBack.position.z = -buildingD / 2 - 0.02
    const glassLeft = new THREE.Mesh(new THREE.PlaneGeometry(buildingD, roofY), glassMat)
    glassLeft.rotation.y = -Math.PI / 2
    glassLeft.position.set(-buildingW / 2 - 0.02, roofY / 2, 0)
    const glassRight = glassLeft.clone()
    glassRight.rotation.y = Math.PI / 2
    glassRight.position.x = buildingW / 2 + stairW + 0.02
    root.add(glassFront, glassBack, glassLeft, glassRight)

    // Glowing MEP Conduit Traces
    const energyGlowMat = new THREE.MeshBasicMaterial({ color: '#34d399' })
    const ahuGlowMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    const vertEnergyBus = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, roofY - 0.4, 8), energyGlowMat)
    vertEnergyBus.position.set(buildingW / 2 - 0.1, roofY / 2, buildingD / 2 + 0.05)
    const horizBus3 = new THREE.Mesh(new THREE.BoxGeometry(buildingW * 0.72, 0.05, 0.05), ahuGlowMat)
    horizBus3.position.set(0.9, 3 * levelHeight + 0.06, buildingD / 2 + 0.05)
    const horizBus2 = new THREE.Mesh(new THREE.BoxGeometry(buildingW * 0.72, 0.05, 0.05), energyGlowMat)
    horizBus2.position.set(0.9, 2 * levelHeight + 0.06, buildingD / 2 + 0.05)
    root.add(vertEnergyBus, horizBus3, horizBus2)

    // Rooftop Tilted Solar PV Array + Steel Struts + Louvered AHU Unit (Clean Mechanical Roof!)
    const solarTex = makeSolarTexture()
    const solarMat = new THREE.MeshStandardMaterial({ map: solarTex, roughness: 0.2, metalness: 0.55, emissive: '#174978', emissiveIntensity: 0.45 })
    const solarRack = new THREE.Group()
    solarRack.position.set(-1.35, roofY + 0.75, -0.25)
    solarRack.rotation.x = 0.46
    const pvPanel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 2.3), solarMat)
    solarRack.add(pvPanel)
    root.add(solarRack)

    const ahuMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.45, metalness: 0.55 })
    const ahuBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.15, 1.9), ahuMat)
    ahuBox.position.set(2.8, roofY + 0.72, -0.3)
    root.add(ahuBox)

    const fanRotor = new THREE.Group()
    fanRotor.position.set(2.8, roofY + 1.33, -0.3)
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 0.14), new THREE.MeshBasicMaterial({ color: '#38bdf8' }))
    const b2 = b1.clone()
    b2.rotation.y = Math.PI / 2
    fanRotor.add(b1, b2)
    root.add(fanRotor)

    const anchors = {
      solar: new THREE.Vector3(-1.35, roofY + 0.75, -0.25),
      ahu: new THREE.Vector3(-2.6, 2.65 * levelHeight, buildingD / 2),
      light: new THREE.Vector3(2.9, 1.65 * levelHeight, buildingD / 2),
      plant: new THREE.Vector3(0.1, 0.85, buildingD / 2),
    }

    objsRef.current = {
      scene,
      camera,
      renderer,
      controls,
      hemiLight,
      moonKey,
      rim,
      plazaMat,
      warmPointLights,
      energyGlowMat,
      ahuGlowMat,
      thermalZoneMats,
      occupantSilhouettes,
      zoneHitTargets,
      anchors,
      roofY,
      levelHeight,
    }

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downPos = { x: 0, y: 0 }
    const onDown = (e) => {
      downPos = { x: e.clientX, y: e.clientY }
    }
    const onUp = (e) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(zoneHitTargets, false)
      if (hits.length > 0) {
        const { zoneKey, yCenter } = hits[0].object.userData
        zoomToZone(zoneKey, yCenter)
      }
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    const onResize = () => {
      if (!container) return
      const w = container.clientWidth || 720
      const h = container.clientHeight || (compact ? 420 : 545)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', onResize)

    let raf = 0
    const tmpVec = new THREE.Vector3()

    const animate = () => {
      raf = requestAnimationFrame(animate)
      fanRotor.rotation.y += 0.075
      controls.update()
      renderer.render(scene, camera)

      if (!compact) {
        const contRect = container.getBoundingClientRect()
        const cw = contRect.width || 720
        const ch = contRect.height || 545
        Object.entries(anchors).forEach(([key, vec]) => {
          tmpVec.copy(vec).project(camera)
          const sx = (tmpVec.x * 0.5 + 0.5) * cw
          const sy = (-tmpVec.y * 0.5 + 0.5) * ch
          const lineEl = lineRefs.current[key]
          const badgeEl = badgeRefs.current[key]
          if (lineEl && badgeEl) {
            const br = badgeEl.getBoundingClientRect()
            const bx = br.left - contRect.left + br.width / 2
            const by = br.top - contRect.top + br.height / 2
            lineEl.setAttribute('x1', bx.toFixed(1))
            lineEl.setAttribute('y1', by.toFixed(1))
            lineEl.setAttribute('x2', sx.toFixed(1))
            lineEl.setAttribute('y2', sy.toFixed(1))
          }
        })
      }
    }
    animate()

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      renderer.dispose()
    }
  }, [compact])

  useEffect(() => {
    const objs = objsRef.current
    if (!objs) return
    objs.controls.autoRotate = autoSpin
    objs.controls.autoRotateSpeed = compact ? 0.85 : 0.4
  }, [autoSpin, compact])

  // Smoothly transition 3D lighting & plaza ground tone between Warm Light and Graphite Dark
  useEffect(() => {
    const objs = objsRef.current
    if (!objs) return
    const isLight = theme === 'light'
    const sky = new THREE.Color(isLight ? '#fff6e3' : '#f5e5c0')
    const ground = new THREE.Color(isLight ? '#b8afa2' : '#181a1c')
    const keyCol = new THREE.Color(isLight ? '#fffaf0' : '#fff0cf')
    const rimCol = new THREE.Color(isLight ? '#e9d4ae' : '#f5b942')
    const plazaTint = new THREE.Color(isLight ? '#bfb4a6' : '#ffffff')

    gsap.to(objs.hemiLight.color, { r: sky.r, g: sky.g, b: sky.b, duration: 0.45 })
    gsap.to(objs.hemiLight.groundColor, { r: ground.r, g: ground.g, b: ground.b, duration: 0.45 })
    gsap.to(objs.hemiLight, { intensity: isLight ? 2.15 : 1.8, duration: 0.45 })
    gsap.to(objs.moonKey.color, { r: keyCol.r, g: keyCol.g, b: keyCol.b, duration: 0.45 })
    gsap.to(objs.rim.color, { r: rimCol.r, g: rimCol.g, b: rimCol.b, duration: 0.45 })
    gsap.to(objs.plazaMat.color, { r: plazaTint.r, g: plazaTint.g, b: plazaTint.b, duration: 0.45 })
  }, [theme])

  // Sync Thermal Red/Blue Heatmap Overlay, Interior Lighting & Occupants with Live Telemetry
  useEffect(() => {
    const objs = objsRef.current
    if (!objs || !active) return
    const isOpt = viewMode === 'optimised' && Boolean(optimised)
    const lightIntensity = Math.max(10.0, Math.min(30.0, (active.lighting_load_kw / 130) * 22.0))

    objs.warmPointLights.forEach((pt) => {
      pt.intensity = lightIntensity
    })
    objs.energyGlowMat.color.set(isOpt ? '#34d399' : '#f59e0b')
    objs.ahuGlowMat.color.set(active.co2_ppm > 1000 ? '#f43f5e' : '#38bdf8')

    // Per-floor Red/Amber/Blue thermal zone tinting
    Object.entries(objs.thermalZoneMats).forEach(([zKey, mat]) => {
      const zTemp = zoneCards[zKey]?.temp ? Number(zoneCards[zKey].temp) : Number(active.indoor_temp_c)
      const col = thermalColorRGB(zTemp)
      gsap.to(mat.color, { r: col.r, g: col.g, b: col.b, duration: 0.55 })
      gsap.to(mat, { opacity: thermalOverlay ? 0.22 : 0.0, duration: 0.4 })
    })

    // Show/hide occupant silhouettes proportional to Occupancy_Rate_Percent
    const totalSlots = objs.occupantSilhouettes.length
    const activeCount = Math.max(1, Math.round((Number(occupancyPct || 65) / 100) * totalSlots))
    objs.occupantSilhouettes.forEach((occ) => {
      occ.visible = occ.userData.slotIndex < activeCount
    })
  }, [active, viewMode, optimised, thermalOverlay, zoneCards, occupancyPct])

  const zoomToZone = (zoneKey, yCenter) => {
    const objs = objsRef.current
    if (!objs) return
    setSelectedZone(zoneKey)
    setAutoSpin(false)
    setActivePreset(zoneKey)
    const y = yCenter ?? (zoneKey === 'plant' ? 1.0 : 4.2)
    gsap.to(objs.controls.target, { x: 0.2, y, z: 0, duration: 0.85, ease: 'power3.out' })
    gsap.to(objs.camera.position, { x: 4.6, y: y + 1.0, z: 6.2, duration: 0.95, ease: 'power3.out' })
  }

  const flyToPreset = (preset) => {
    const objs = objsRef.current
    if (!objs) return
    setActivePreset(preset)
    const { camera, controls, roofY, levelHeight } = objs

    if (preset === 'overview') {
      setSelectedZone(null)
      gsap.to(controls.target, { x: 0.3, y: 4.0, z: 0, duration: 0.9, ease: 'power3.inOut' })
      gsap.to(camera.position, { x: 11.6, y: 7.6, z: 13.9, duration: 0.95, ease: 'power3.inOut' })
    } else if (preset === 'solar') {
      setSelectedZone(null)
      setAutoSpin(false)
      gsap.to(controls.target, { x: 0.2, y: roofY + 0.4, z: -0.2, duration: 0.85, ease: 'power3.inOut' })
      gsap.to(camera.position, { x: 4.2, y: roofY + 3.4, z: 6.8, duration: 0.95, ease: 'power3.inOut' })
    } else if (preset === 'plant') {
      zoomToZone('plant', levelHeight * 0.5)
    } else if (preset === 'inside') {
      zoomToZone('level2', 2 * levelHeight + levelHeight * 0.5)
    } else if (preset === 'hottest') {
      zoomToZone('level3', 3 * levelHeight + levelHeight * 0.5)
    }
  }

  const nudgeZoom = (factor) => {
    const objs = objsRef.current
    if (!objs) return
    const { camera, controls } = objs
    const dir = new THREE.Vector3().subVectors(camera.position, controls.target)
    dir.setLength(Math.max(4.0, Math.min(26, dir.length() * factor))).add(controls.target)
    gsap.to(camera.position, { x: dir.x, y: dir.y, z: dir.z, duration: 0.4, ease: 'power2.out' })
  }

  const lightingPct = active ? Math.min(100, Math.round((active.lighting_load_kw / 250) * 100)) : 60
  const runningAhus = active ? Math.max(1, Math.min(4, Math.round((active.hvac_load_kw / 550) * 4))) : 2
  const activeCard = selectedZone ? zoneCards[selectedZone] : null

  return (
    <div className="center-stage" style={{ minHeight: compact ? 425 : 595 }}>
      {!compact && (
        <div
          style={{
            position: 'relative',
            zIndex: 12,
            padding: '12px 16px 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700 }} className="font-display">
              3D Architectural Cutaway — {buildingMeta?.building_id}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {buildingMeta?.building_type} · {totalFloors} Floors ({Math.round(buildingMeta?.floor_area_m2 || 15000).toLocaleString()} m²) · Click any glass room or thermal zone
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="pill-switch">
              <button type="button" className={thermalOverlay ? 'active' : ''} onClick={() => setThermalOverlay(true)}>
                Thermal Heat
              </button>
              <button type="button" className={!thermalOverlay ? 'active' : ''} onClick={() => setThermalOverlay(false)}>
                Clear Glass
              </button>
            </div>

            {optimised && (
              <div className="pill-switch">
                <button type="button" className={viewMode === 'baseline' ? 'active' : ''} onClick={() => setViewMode('baseline')}>
                  Before Fix
                </button>
                <button type="button" className={viewMode === 'optimised' ? 'active' : ''} onClick={() => setViewMode('optimised')}>
                  After EcoPulse Fix
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div style={{ position: 'relative', flex: 1, display: 'flex' }}>
        <div ref={mountRef} style={{ flex: 1, width: '100%', minHeight: compact ? 405 : 500, cursor: 'grab' }} />

        {/* Thermal Red / Blue Scale + Floor Heat Navigation Pills */}
        {!compact && thermalOverlay && (
          <div
            style={{
              position: 'absolute',
              left: 14,
              bottom: 14,
              zIndex: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              background: 'var(--surface-elev)',
              backdropFilter: 'blur(8px)',
              padding: '8px 10px',
              borderRadius: 10,
              border: '1px solid var(--border-strong)',
            }}
          >
            <div
              style={{
                width: 9,
                height: 76,
                borderRadius: 4,
                background: 'linear-gradient(180deg, #ef4444 0%, #f97316 28%, #eab308 52%, #38bdf8 78%, #2563eb 100%)',
              }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: 76, fontSize: 10 }} className="font-mono">
              <button
                type="button"
                onClick={() => zoomToZone('level3', 3 * 1.98 + 1.0)}
                style={{ background: 'none', border: 'none', color: theme === 'light' ? '#b91c1c' : '#fda4af', padding: 0, cursor: 'pointer', textAlign: 'left', fontWeight: 700 }}
              >
                Hot: {zoneCards.level3?.temp}°C
              </button>
              <button
                type="button"
                onClick={() => zoomToZone('level2', 2 * 1.98 + 1.0)}
                style={{ background: 'none', border: 'none', color: theme === 'light' ? '#8c5a00' : '#fde047', padding: 0, cursor: 'pointer', textAlign: 'left', fontWeight: 600 }}
              >
                Mid: {zoneCards.level2?.temp}°C
              </button>
              <button
                type="button"
                onClick={() => zoomToZone('level1', 1 * 1.98 + 1.0)}
                style={{ background: 'none', border: 'none', color: theme === 'light' ? '#0369a1' : '#7dd3fc', padding: 0, cursor: 'pointer', textAlign: 'left', fontWeight: 700 }}
              >
                Cool: {zoneCards.level1?.temp}°C
              </button>
            </div>
          </div>
        )}

        {!compact && active && (
          <>
            <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 8 }}>
              <line ref={(el) => (lineRefs.current.solar = el)} stroke={theme === 'light' ? '#3d5e0a' : '#B9E769'} strokeWidth="1.5" strokeOpacity="0.85" />
              <line ref={(el) => (lineRefs.current.ahu = el)} stroke={theme === 'light' ? '#0369a1' : '#38bdf8'} strokeWidth="1.5" strokeOpacity="0.85" />
              <line ref={(el) => (lineRefs.current.light = el)} stroke={theme === 'light' ? '#8c5a00' : '#F5B942'} strokeWidth="1.5" strokeOpacity="0.85" />
              <line ref={(el) => (lineRefs.current.plant = el)} stroke={theme === 'light' ? '#3d5e0a' : '#B9E769'} strokeWidth="1.5" strokeOpacity="0.85" />
            </svg>

            <button type="button" ref={(el) => (badgeRefs.current.solar = el)} className="callout-badge" style={{ left: '3%', top: '6%' }} onClick={() => flyToPreset('solar')}>
              <Sun size={16} color={theme === 'light' ? '#3d5e0a' : '#B9E769'} />
              <div>
                <div className="callout-label">Solar Output</div>
                <div className="callout-val font-mono">{active.renewable_kw.toFixed(1)} kW</div>
              </div>
            </button>

            <button type="button" ref={(el) => (badgeRefs.current.ahu = el)} className="callout-badge" style={{ left: '2%', top: '37%' }} onClick={() => flyToPreset('inside')}>
              <Wind size={16} color={theme === 'light' ? '#0369a1' : '#38bdf8'} />
              <div>
                <div className="callout-label">AHU</div>
                <div className="callout-val font-mono">{runningAhus} / 4 Running</div>
              </div>
            </button>

            <button type="button" ref={(el) => (badgeRefs.current.light = el)} className="callout-badge" style={{ right: '3%', top: '44%' }} onClick={() => zoomToZone('level1', 2.9)}>
              <Lightbulb size={16} color={theme === 'light' ? '#8c5a00' : '#F5B942'} />
              <div>
                <div className="callout-label">Lighting</div>
                <div className="callout-val font-mono">{lightingPct}% Load</div>
              </div>
            </button>

            <button type="button" ref={(el) => (badgeRefs.current.plant = el)} className="callout-badge" style={{ left: '42%', bottom: '5%' }} onClick={() => flyToPreset('plant')}>
              <Snowflake size={16} color={theme === 'light' ? '#0369a1' : '#38bdf8'} />
              <div>
                <div className="callout-label">HVAC Plant</div>
                <div className="callout-val font-mono">{active.hvac_load_kw.toFixed(1)} kW</div>
              </div>
            </button>
          </>
        )}

        {!compact && activeCard && (
          <div
            style={{
              position: 'absolute',
              right: 14,
              top: 10,
              zIndex: 14,
              width: 245,
              background: 'var(--surface-elev)',
              backdropFilter: 'blur(12px)',
              border: '1px solid var(--border-strong)',
              borderRadius: 12,
              padding: 12,
              color: 'var(--text-main)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <strong className="font-display" style={{ fontSize: 13 }}>{activeCard.title}</strong>
              <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={() => flyToPreset('overview')}>
                Reset
              </button>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 8 }}>
              Estimated zone view (building-level CSV telemetry)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11.5 }} className="font-mono">
              <div><span style={{ color: 'var(--text-muted)' }}>Temp</span><br /><strong>{activeCard.temp}°C</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Air CO2</span><br /><strong>{activeCard.co2} ppm</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Zone Power</span><br /><strong>{activeCard.kw} kW</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Occupancy</span><br /><strong>{activeCard.occ}%</strong></div>
            </div>
          </div>
        )}
      </div>

      {!compact && (
        <div
          style={{
            position: 'relative',
            zIndex: 12,
            padding: '8px 14px 11px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface-elev)',
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              ['overview', 'Full Building', Maximize2],
              ['hottest', 'Zoom: Hottest Floor', Flame],
              ['inside', 'Zoom: Office Interior', Focus],
              ['plant', 'Zoom: HVAC Chillers', Focus],
              ['solar', 'Zoom: Rooftop Solar', Sun],
            ].map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                className={`btn ${activePreset === id ? 'btn-primary' : ''}`}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => flyToPreset(id)}
              >
                <Icon size={12} /> {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button type="button" className="btn" style={{ padding: '5px 8px' }} onClick={() => nudgeZoom(0.76)} title="Zoom In">
              <ZoomIn size={13} />
            </button>
            <button type="button" className="btn" style={{ padding: '5px 8px' }} onClick={() => nudgeZoom(1.26)} title="Zoom Out">
              <ZoomOut size={13} />
            </button>
            <button type="button" className="btn" style={{ padding: '5px 9px', fontSize: 11.5 }} onClick={() => setAutoSpin((s) => !s)}>
              <RotateCcw size={12} /> {autoSpin ? 'Orbit: On' : 'Orbit: Off'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
