import React, { useEffect, useRef, useState } from 'react';
import { BASE_BUILDINGS, BASE_HELIPADS, Camera, HighwayRoute, HOME_BASE, MAIN_HELIDECK, SimulationState, Vector2D, WORLD_HEIGHT, WORLD_WIDTH } from '../types';

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4.5;
const DOUBLE_CLICK_DELAY_MS = 400;

interface CanvasSimulationProps {
  state: SimulationState;
  camera: Camera;
  setCamera: React.Dispatch<React.SetStateAction<Camera>>;
  onCanvasClick: (pos: Vector2D) => void;
  showMstHighways?: boolean;
  showConvexHulls?: boolean;
}

interface DragState {
  pointerId: number;
  button: number;
  isPanning: boolean;
  startX: number;
  startY: number;
  cameraX: number;
  cameraY: number;
  moved: boolean;
}

function clampCamera(camera: Camera): Camera {
  if (![camera.x, camera.y, camera.zoom].every(Number.isFinite)) {
    return { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: MIN_ZOOM };
  }
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.zoom));

  return {
    zoom,
    x: Math.max(-WORLD_WIDTH * 0.25, Math.min(WORLD_WIDTH * 1.25, camera.x)),
    y: Math.max(-WORLD_HEIGHT * 0.25, Math.min(WORLD_HEIGHT * 1.25, camera.y)),
  };
}

function zoomAroundPoint(
  camera: Camera,
  zoom: number,
  screenX: number,
  screenY: number,
  width: number,
  height: number
): Camera {
  if (![camera.x, camera.y, camera.zoom, zoom, screenX, screenY, width, height]
    .every(Number.isFinite) || camera.zoom <= 0 || zoom <= 0 || width <= 0 || height <= 0) {
    return camera;
  }
  const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
  if (!Number.isFinite(nextZoom)) return camera;
  const worldX = camera.x + (screenX - width / 2) / camera.zoom;
  const worldY = camera.y + (screenY - height / 2) / camera.zoom;
  const nextX = worldX - (screenX - width / 2) / nextZoom;
  const nextY = worldY - (screenY - height / 2) / nextZoom;
  if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return camera;

  return clampCamera({
    x: nextX,
    y: nextY,
    zoom: nextZoom,
  });
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  fontSize: number,
  pillScale = 1
) {
  ctx.save();
  ctx.font = `700 ${fontSize}px ui-monospace, monospace`;
  const width = ctx.measureText(text).width + 14 * pillScale;
  const height = fontSize + 8 * pillScale;
  const radius = height / 2;
  const left = x - width / 2;
  const top = y - height / 2;

  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.lineTo(left + width - radius, top);
  ctx.quadraticCurveTo(left + width, top, left + width, top + radius);
  ctx.lineTo(left + width, top + height - radius);
  ctx.quadraticCurveTo(left + width, top + height, left + width - radius, top + height);
  ctx.lineTo(left + radius, top + height);
  ctx.quadraticCurveTo(left, top + height, left, top + height - radius);
  ctx.lineTo(left, top + radius);
  ctx.quadraticCurveTo(left, top, left + radius, top);
  ctx.closePath();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * pillScale;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawWorldLabel(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  position: Vector2D,
  text: string,
  color: string,
  fontSize: number,
  pillScale = 1
) {
  ctx.save();
  ctx.translate(position.x, position.y);
  ctx.scale(1 / camera.zoom, 1 / camera.zoom);
  drawLabel(ctx, 0, 0, text, color, fontSize, pillScale);
  ctx.restore();
}

function drawParkedFighterJet(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  position: Vector2D,
  label: string
) {
  ctx.save();
  ctx.translate(position.x, position.y);
  ctx.rotate(-Math.PI / 4);

  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 8]);
  ctx.strokeRect(-58, -68, 116, 136);
  ctx.setLineDash([]);

  ctx.fillStyle = '#111827';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -58);
  ctx.lineTo(8, -36);
  ctx.lineTo(13, -16);
  ctx.lineTo(48, 8);
  ctx.lineTo(51, 15);
  ctx.lineTo(15, 7);
  ctx.lineTo(13, 23);
  ctx.lineTo(24, 39);
  ctx.lineTo(19, 44);
  ctx.lineTo(5, 36);
  ctx.lineTo(0, 44);
  ctx.lineTo(-5, 36);
  ctx.lineTo(-19, 44);
  ctx.lineTo(-24, 39);
  ctx.lineTo(-13, 23);
  ctx.lineTo(-15, 7);
  ctx.lineTo(-51, 15);
  ctx.lineTo(-48, 8);
  ctx.lineTo(-13, -16);
  ctx.lineTo(-8, -36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#374151';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 7, 24);
    ctx.lineTo(side * 19, 40);
    ctx.lineTo(side * 15, 44);
    ctx.lineTo(side * 3, 35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.5;
  for (const side of [-1, 1]) {
    ctx.fillRect(side * 39 - 3, 10, 6, 14);
    ctx.strokeRect(side * 39 - 3, 10, 6, 14);
  }

  ctx.fillStyle = '#0b1320';
  ctx.strokeStyle = '#64748b';
  ctx.beginPath();
  ctx.moveTo(0, -39);
  ctx.lineTo(5, -20);
  ctx.lineTo(4, -4);
  ctx.lineTo(0, 1);
  ctx.lineTo(-4, -4);
  ctx.lineTo(-5, -20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  drawWorldLabel(ctx, camera, { x: position.x, y: position.y + 82 }, label, '#fde047', 10);
}

function drawHighway(ctx: CanvasRenderingContext2D, route: HighwayRoute) {
  const points = route.highwayPoints ?? route.points;
  const drawPath = () => {
    ctx.beginPath();
    points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 82;
  drawPath();
  ctx.stroke();

  ctx.strokeStyle = '#172033';
  ctx.lineWidth = 62;
  drawPath();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([36, 32]);
  drawPath();
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawHomeBase(ctx: CanvasRenderingContext2D, camera: Camera) {
  const { x, y } = HOME_BASE;

  if (camera.zoom >= 0.12) {
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';

    const runwayY = y - 360;
    ctx.fillStyle = '#475569';
    ctx.fillRect(x - 490, runwayY - 50, 980, 100);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 4;
    ctx.strokeRect(x - 490, runwayY - 50, 980, 100);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
    ctx.lineWidth = 4;
    ctx.setLineDash([34, 28]);
    ctx.beginPath();
    ctx.moveTo(x - 420, runwayY);
    ctx.lineTo(x + 420, runwayY);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const end of [-1, 1]) {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let bar = 0; bar < 6; bar++) {
        const thresholdX = x + end * (430 + bar * 10);
        ctx.moveTo(thresholdX, runwayY - 42);
        ctx.lineTo(thresholdX, runwayY + 42);
      }
      ctx.stroke();
      drawWorldLabel(
        ctx,
        camera,
        { x: x + end * 460, y: runwayY - 68 },
        end < 0 ? '09L' : '27R',
        '#f8fafc',
        13
      );
    }

    const mainTaxiwayTop = y - 210;
    const mainTaxiwayHeight = 72;
    const flightlineTop = y - 120;
    const flightlineHeight = 200;
    const hangar = BASE_BUILDINGS.find((building) => building.id === 'MAINTENANCE');
    if (!hangar) throw new Error('Missing maintenance hangar for taxiway routing');
    const hangarTop = hangar.y - hangar.height / 2;

    ctx.fillStyle = '#1e2631';
    ctx.fillRect(x - 570, mainTaxiwayTop, 1140, mainTaxiwayHeight);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 570, mainTaxiwayTop, 1140, mainTaxiwayHeight);
    ctx.fillStyle = '#1e2631';
    ctx.fillRect(x - 280, flightlineTop, 560, flightlineHeight);
    ctx.strokeStyle = '#475569';
    ctx.strokeRect(x - 280, flightlineTop, 560, flightlineHeight);

    const leftConnectorX = x - 390;
    ctx.fillStyle = '#1e2631';
    ctx.fillRect(leftConnectorX - 36, runwayY + 50, 72, mainTaxiwayTop - runwayY - 50);
    const hangarConnectorX = x + 440;
    ctx.fillRect(hangarConnectorX - 42, runwayY + 50, 84, hangarTop - runwayY - 50);
    ctx.fillRect(x - 42, mainTaxiwayTop + mainTaxiwayHeight - 2, 84, flightlineTop - mainTaxiwayTop - mainTaxiwayHeight + 4);

    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 18]);
    ctx.beginPath();
    ctx.moveTo(x - 535, mainTaxiwayTop + mainTaxiwayHeight / 2);
    ctx.lineTo(x + 535, mainTaxiwayTop + mainTaxiwayHeight / 2);
    ctx.moveTo(leftConnectorX, runwayY + 58);
    ctx.lineTo(leftConnectorX, mainTaxiwayTop - 8);
    ctx.moveTo(hangarConnectorX, runwayY + 58);
    ctx.lineTo(hangarConnectorX, hangarTop - 8);
    ctx.moveTo(x, mainTaxiwayTop + mainTaxiwayHeight);
    ctx.lineTo(x, flightlineTop + 18);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const [index, jetX] of [-180, 0, 180].entries()) {
      drawParkedFighterJet(ctx, camera, { x: x + jetX, y: y - 20 }, `JET-0${index + 1}`);
    }

    for (const building of BASE_BUILDINGS) {
      const left = building.x - building.width / 2;
      const top = building.y - building.height / 2;
      const right = left + building.width;
      const bottom = top + building.height;
      const buildingFill = building.id === 'MAIN_HELIDECK'
        ? '#1a222c'
        : building.id === 'ATC'
          ? '#2b332c'
          : '#252e38';
      ctx.save();
      ctx.shadowColor = '#0f172a';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = buildingFill;
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.rect(left, top, building.width, building.height);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (building.id === 'MAIN_HELIDECK') {
        ctx.fillStyle = buildingFill;
        ctx.fillRect(left + 10, top + 10, building.width - 20, building.height - 20);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        for (const seamX of [left + 80, left + 160, left + 480, left + 560]) {
          ctx.beginPath();
          ctx.moveTo(seamX, top + 28);
          ctx.lineTo(seamX, bottom - 28);
          ctx.stroke();
        }
        for (const seamY of [top + 75, top + 225]) {
          ctx.beginPath();
          ctx.moveTo(left + 28, seamY);
          ctx.lineTo(right - 28, seamY);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.8)';
        ctx.lineWidth = 1;
        ctx.strokeRect(left + 30, top + 30, building.width - 60, building.height - 60);

        ctx.lineWidth = 7;
        for (let offset = 14, stripeIndex = 0; offset < building.width - 24; offset += 22, stripeIndex++) {
          ctx.strokeStyle = stripeIndex % 2 === 0 ? '#fbbf24' : '#0f172a';
          ctx.beginPath();
          ctx.moveTo(left + offset, top + 3);
          ctx.lineTo(left + offset + 13, top + 16);
          ctx.moveTo(left + offset, bottom - 16);
          ctx.lineTo(left + offset + 13, bottom - 3);
          ctx.stroke();
        }
        for (let offset = 14, stripeIndex = 0; offset < building.height - 24; offset += 22, stripeIndex++) {
          ctx.strokeStyle = stripeIndex % 2 === 0 ? '#fbbf24' : '#0f172a';
          ctx.beginPath();
          ctx.moveTo(left + 3, top + offset);
          ctx.lineTo(left + 16, top + offset + 13);
          ctx.moveTo(right - 16, top + offset);
          ctx.lineTo(right - 3, top + offset + 13);
          ctx.stroke();
        }

        for (const lightX of [left + 28, right - 28]) {
          for (const lightY of [top + 28, bottom - 28]) {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(lightX - 6, lightY - 6, 12, 12);
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 2;
            ctx.strokeRect(lightX - 6, lightY - 6, 12, 12);
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(lightX, lightY - 6);
            ctx.lineTo(lightX, lightY - 16);
            ctx.stroke();
            ctx.fillStyle = '#fef08a';
            ctx.fillRect(lightX - 3, lightY - 21, 6, 6);
          }
        }

      } else if (building.id === 'ATC') {
        ctx.beginPath();
        ctx.moveTo(left + 30, top + 16);
        ctx.lineTo(right - 30, top + 16);
        ctx.lineTo(right - 16, top + 30);
        ctx.lineTo(right - 16, bottom - 30);
        ctx.lineTo(right - 30, bottom - 16);
        ctx.lineTo(left + 30, bottom - 16);
        ctx.lineTo(left + 16, bottom - 30);
        ctx.lineTo(left + 16, top + 30);
        ctx.closePath();
        ctx.fillStyle = '#1f2933';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 12;
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.strokeRect(left + 32, top + 32, building.width - 64, building.height - 64);

        for (const ventY of [building.y - 36, building.y - 4]) {
          ctx.fillStyle = '#111827';
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 2;
          ctx.fillRect(building.x - 70, ventY, 42, 20);
          ctx.strokeRect(building.x - 70, ventY, 42, 20);
          ctx.strokeStyle = '#475569';
          for (let grill = 0; grill < 4; grill++) {
            ctx.beginPath();
            ctx.moveTo(building.x - 64 + grill * 9, ventY + 3);
            ctx.lineTo(building.x - 64 + grill * 9, ventY + 17);
            ctx.stroke();
          }
        }

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(building.x + 25, building.y - 48, 34, 34);
        ctx.fillStyle = '#475569';
        ctx.fillRect(building.x + 31, building.y - 54, 20, 26);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.strokeRect(building.x + 31, building.y - 54, 20, 26);
        ctx.fillStyle = '#1f2933';
        ctx.fillRect(building.x + 25, building.y - 58, 34, 5);
        ctx.fillRect(building.x + 25, building.y - 26, 34, 5);

        ctx.save();
        ctx.translate(building.x, building.y + 69);
        ctx.scale(1 / camera.zoom, 1 / camera.zoom);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 14px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HQ-OPS', 0, 0);
        ctx.restore();
      } else {
        ctx.fillStyle = buildingFill;
        ctx.fillRect(left + 10, top + 10, building.width - 20, building.height - 20);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1;
        for (let ribY = top + 12; ribY < bottom - 10; ribY += 12) {
          ctx.beginPath();
          ctx.moveTo(left + 12, ribY);
          ctx.lineTo(right - 12, ribY);
          ctx.stroke();
        }

        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(building.x - 3, top + 8);
        ctx.lineTo(building.x - 3, bottom - 8);
        ctx.moveTo(building.x + 3, top + 8);
        ctx.lineTo(building.x + 3, bottom - 8);
        ctx.stroke();

        const bayLeft = building.x - 76;
        ctx.fillStyle = '#1e2631';
        ctx.fillRect(bayLeft, top - 42, 152, 50);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(building.x - 66, top + 8, 132, 36);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(building.x - 72, top + 6);
        ctx.lineTo(building.x + 72, top + 6);
        ctx.moveTo(building.x - 72, top + 46);
        ctx.lineTo(building.x + 72, top + 46);
        ctx.stroke();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(building.x, top + 10);
        ctx.lineTo(building.x, top + 42);
        ctx.stroke();

        ctx.save();
        ctx.translate(building.x, building.y + 52);
        ctx.scale(1 / camera.zoom, 1 / camera.zoom);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 14px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HGR-01', 0, 0);
        ctx.restore();
      }
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.moveTo(MAIN_HELIDECK.x, MAIN_HELIDECK.y - 112);
    ctx.lineTo(MAIN_HELIDECK.x, MAIN_HELIDECK.y + 112);
    ctx.stroke();
    ctx.restore();

    for (const pad of BASE_HELIPADS) {
      const color = pad.squad === 'ALPHA' ? '#7dd3fc' : '#fde68a';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, 24, 0, Math.PI * 2);
      ctx.stroke();
      for (let light = 0; light < 8; light++) {
        const angle = light * Math.PI / 4;
        ctx.fillStyle = color;
        ctx.fillRect(
          pad.x + Math.cos(angle) * 36 - 2,
          pad.y + Math.sin(angle) * 36 - 2,
          4,
          4
        );
      }
      ctx.font = '700 31px ui-monospace, monospace';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', pad.x, pad.y);
      ctx.save();
      ctx.translate(pad.x, pad.y + 38);
      ctx.scale(1 / camera.zoom, 1 / camera.zoom);
      ctx.fillStyle = color;
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pad.label, 0, 0);
      ctx.restore();
    }

    const fenceLeft = x - 900;
    const fenceRight = x + 820;
    const fenceTop = y - 500;
    const fenceBottom = y + 500;
    const gateX = x + 820;
    const gateY = y + 80;
    const gateOpeningHalf = 96;
    const checkpointLeft = gateX - 190;
    const checkpointTop = gateY - 140;

    ctx.fillStyle = '#303a46';
    ctx.fillRect(checkpointLeft, checkpointTop, 380, 280);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x + 440, gateY - 38, WORLD_WIDTH - (x + 440), 76);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(x + 440, gateY - 28, WORLD_WIDTH - (x + 440), 56);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 440, gateY - 38);
    ctx.lineTo(WORLD_WIDTH, gateY - 38);
    ctx.moveTo(x + 440, gateY + 38);
    ctx.lineTo(WORLD_WIDTH, gateY + 38);
    ctx.stroke();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 18]);
    ctx.beginPath();
    ctx.moveTo(x + 448, gateY);
    ctx.lineTo(WORLD_WIDTH, gateY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 8;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(fenceLeft, fenceTop);
    ctx.lineTo(fenceRight, fenceTop);
    ctx.lineTo(fenceRight, gateY - gateOpeningHalf);
    ctx.moveTo(fenceRight, gateY + gateOpeningHalf);
    ctx.lineTo(fenceRight, fenceBottom);
    ctx.lineTo(fenceLeft, fenceBottom);
    ctx.lineTo(fenceLeft, fenceTop);
    ctx.stroke();

    const towers = [
      { x: fenceLeft + 42, y: fenceTop + 42, direction: -3 * Math.PI / 4, label: 'TWR-01', dx: -18, dy: -38 },
      { x: fenceRight - 42, y: fenceTop + 42, direction: -Math.PI / 4, label: 'TWR-02', dx: 18, dy: -38 },
      { x: fenceLeft + 42, y: fenceBottom - 42, direction: 3 * Math.PI / 4, label: 'TWR-03', dx: -18, dy: 38 },
      { x: fenceRight - 42, y: fenceBottom - 42, direction: Math.PI / 4, label: 'TWR-04', dx: 18, dy: 38 },
    ];
    for (const tower of towers) {
      ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
      ctx.beginPath();
      ctx.moveTo(tower.x, tower.y);
      ctx.lineTo(
        tower.x + Math.cos(tower.direction - 0.24) * 230,
        tower.y + Math.sin(tower.direction - 0.24) * 230
      );
      ctx.lineTo(
        tower.x + Math.cos(tower.direction + 0.24) * 230,
        tower.y + Math.sin(tower.direction + 0.24) * 230
      );
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.shadowColor = '#0f172a';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = '#334155';
      ctx.fillRect(tower.x - 28, tower.y - 28, 56, 56);
      ctx.restore();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.strokeRect(tower.x - 28, tower.y - 28, 56, 56);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(tower.x - 21, tower.y - 21, 42, 42);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(tower.x - 21, tower.y - 21, 42, 42);
      ctx.beginPath();
      ctx.moveTo(tower.x - 18, tower.y - 18);
      ctx.lineTo(tower.x + 18, tower.y + 18);
      ctx.moveTo(tower.x + 18, tower.y - 18);
      ctx.lineTo(tower.x - 18, tower.y + 18);
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.fillRect(tower.x - 9, tower.y - 9, 18, 18);
      drawWorldLabel(
        ctx,
        camera,
        { x: tower.x + tower.dx, y: tower.y + tower.dy },
        tower.label,
        '#fbbf24',
        10
      );
    }

    for (const guardhouseY of [gateY - 76, gateY + 76]) {
      const guardhouseX = gateX - 62;
      ctx.save();
      ctx.shadowColor = '#0f172a';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(guardhouseX - 42, guardhouseY - 27, 84, 54);
      ctx.restore();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 4;
      ctx.strokeRect(guardhouseX - 42, guardhouseY - 27, 84, 54);
      ctx.fillStyle = '#334155';
      ctx.fillRect(guardhouseX - 34, guardhouseY - 19, 68, 38);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(guardhouseX - 22, guardhouseY - 8, 44, 16);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(guardhouseX - 22, guardhouseY - 8, 44, 16);
    }

    for (const barrierY of [gateY - 46, gateY + 46]) {
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(gateX - 112, barrierY + 8);
      ctx.lineTo(gateX - 104, barrierY - 8);
      ctx.lineTo(gateX - 28, barrierY - 8);
      ctx.lineTo(gateX - 20, barrierY + 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      for (let marker = 0; marker < 4; marker++) {
        ctx.fillRect(gateX - 98 + marker * 18, barrierY - 2, 8, 4);
      }
    }

    for (const armX of [gateX - 18, gateX + 18]) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(armX - 6, gateY - 34, 12, 12);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.strokeRect(armX - 6, gateY - 34, 12, 12);
      for (let stripe = 0; stripe < 7; stripe++) {
        ctx.fillStyle = stripe % 2 === 0 ? '#dc2626' : '#f8fafc';
        ctx.fillRect(armX - 4, gateY - 27 + stripe * 8, 8, 8);
      }
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.strokeRect(armX - 4, gateY - 27, 8, 56);
    }
    drawWorldLabel(
      ctx,
      camera,
      { x: gateX, y: gateY - 126 },
      'GATE-01',
      '#f8fafc',
      12
    );
    ctx.restore();
  }

  drawWorldLabel(
    ctx,
    camera,
    { x, y: y - 270 },
    HOME_BASE.name,
    '#86efac',
    18,
    1.4
  );
}

export default function CanvasSimulation({
  state,
  camera,
  setCamera,
  onCanvasClick,
  showMstHighways = false,
  showConvexHulls = false,
}: CanvasSimulationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const spacePressedRef = useRef(false);
  const pendingClickRef = useRef<number | null>(null);
  const lastClickRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const [followDroneId, setFollowDroneId] = useState<'alpha-1' | 'bravo-2' | null>(null);
  const simulationStateRef = useRef(state);
  simulationStateRef.current = state;
  const alphaLeaderAlive = state.drones.some((drone) =>
    drone.id === 'alpha-1' && !drone.isDestroyed
  );
  const bravoLeaderAlive = state.drones.some((drone) =>
    drone.id === 'bravo-2' && !drone.isDestroyed
  );

  useEffect(() => () => {
    if (pendingClickRef.current !== null) window.clearTimeout(pendingClickRef.current);
  }, []);

  useEffect(() => {
    if (!followDroneId) return;
    let animationFrameId: number;

    const followFrame = () => {
      const targetDrone = simulationStateRef.current.drones.find(
        (drone) => drone.id === followDroneId && !drone.isDestroyed
      );
      if (!targetDrone) {
        setFollowDroneId(null);
        return;
      }

      setCamera((previous) => {
        const nextX = previous.x + (targetDrone.position.x - previous.x) * 0.35;
        const nextY = previous.y + (targetDrone.position.y - previous.y) * 0.35;
        if (!Number.isFinite(previous.zoom) || !Number.isFinite(nextX) || !Number.isFinite(nextY)) {
          return previous;
        }
        if (Math.abs(nextX - previous.x) < 0.01 && Math.abs(nextY - previous.y) < 0.01) {
          return previous;
        }
        return clampCamera({ x: nextX, y: nextY, zoom: previous.zoom });
      });
      animationFrameId = window.requestAnimationFrame(followFrame);
    };

    animationFrameId = window.requestAnimationFrame(followFrame);
    return () => window.cancelAnimationFrame(animationFrameId);
  }, [followDroneId, setCamera]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;

      if (event.code === 'Space') {
        spacePressedRef.current = true;
        event.preventDefault();
        return;
      }

      const zoomFactor = event.key === '+' || event.key === '='
        ? 1.5
        : event.key === '-' ? 1 / 1.5 : null;
      if (zoomFactor !== null) {
        const canvas = canvasRef.current;
        if (canvas) {
          setCamera((previous) => zoomAroundPoint(
            previous,
            previous.zoom * zoomFactor,
            canvas.width / 2,
            canvas.height / 2,
            canvas.width,
            canvas.height
          ));
        }
        event.preventDefault();
      } else if (event.key === '0') {
        setCamera(clampCamera({ x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: MIN_ZOOM }));
        event.preventDefault();
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') spacePressedRef.current = false;
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [setCamera]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const screenX = event.clientX - rect.left;
      const screenY = event.clientY - rect.top;
      setCamera((previous) => zoomAroundPoint(
        previous,
        previous.zoom * Math.exp(-event.deltaY * 0.003),
        screenX,
        screenY,
        canvas.width,
        canvas.height
      ));
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [setCamera]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    const resizeCanvas = () => {
      const width = Math.max(1, Math.round(parent.clientWidth));
      const height = Math.max(1, Math.round(parent.clientHeight));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      setCamera((previous) => clampCamera(previous));
    };

    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(parent);
    resizeCanvas();
    return () => observer.disconnect();
  }, [setCamera]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width || canvas.parentElement?.clientWidth || 1600;
    const height = canvas.height || canvas.parentElement?.clientHeight || 900;
    const viewCamera = clampCamera(camera);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#090D16';
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(
      viewCamera.zoom,
      0,
      0,
      viewCamera.zoom,
      width / 2 - viewCamera.x * viewCamera.zoom,
      height / 2 - viewCamera.y * viewCamera.zoom
    );

    const overview = viewCamera.zoom < 0.55;
    const gridSize = overview ? 240 : 80;
    ctx.strokeStyle = overview ? 'rgba(51, 65, 85, 0.48)' : '#1E293B';
    ctx.lineWidth = 1 / viewCamera.zoom;
    for (let x = 0; x <= WORLD_WIDTH; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= WORLD_HEIGHT; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_WIDTH, y);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 2 / viewCamera.zoom;
    ctx.setLineDash([18 / viewCamera.zoom, 12 / viewCamera.zoom]);
    [WORLD_WIDTH / 3, WORLD_WIDTH * 2 / 3].forEach((x) => {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_HEIGHT);
      ctx.stroke();
    });
    [WORLD_HEIGHT / 3, WORLD_HEIGHT * 2 / 3].forEach((y) => {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_WIDTH, y);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    for (const route of state.highways) drawHighway(ctx, route);
    drawHomeBase(ctx, viewCamera);
    if (showMstHighways) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const route of state.algorithmOverlays.mstEdges) {
        const points = route.highwayPoints ?? route.points;
        ctx.beginPath();
        points.forEach((point, index) => {
          if (index === 0) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x, point.y);
        });
        ctx.stroke();
      }
      ctx.restore();
    }

    const viewport = {
      left: viewCamera.x - width / (2 * viewCamera.zoom),
      right: viewCamera.x + width / (2 * viewCamera.zoom),
      top: viewCamera.y - height / (2 * viewCamera.zoom),
      bottom: viewCamera.y + height / (2 * viewCamera.zoom),
    };
    const detailedCity = viewCamera.zoom >= 0.4;
    const showStreetMarkings = viewCamera.zoom >= 0.45;

    for (const city of state.cities) {
      const cityRadius = city.radius;
      if (
        city.center.x + cityRadius < viewport.left ||
        city.center.x - cityRadius > viewport.right ||
        city.center.y + cityRadius < viewport.top ||
        city.center.y - cityRadius > viewport.bottom
      ) continue;

      const streetWidth = 48;
      const avenueWidth = 64;
      const streetSpacing = 180;
      const blockSize = streetSpacing - streetWidth - 20;
      const buildingInset = 12;
      const streetCount = Math.ceil(cityRadius / streetSpacing);
      const ringRadius = cityRadius - 80;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.22)';
      ctx.beginPath();
      ctx.arc(city.center.x, city.center.y, cityRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(city.center.x, city.center.y, cityRadius, 0, Math.PI * 2);
      ctx.clip();

      const traceStreets = (includeAvenues: boolean) => {
        for (let index = -streetCount; index <= streetCount; index++) {
          if (index === 0 && !includeAvenues) continue;
          const offset = index * streetSpacing;
          ctx.moveTo(city.center.x + offset, city.center.y - cityRadius);
          ctx.lineTo(city.center.x + offset, city.center.y + cityRadius);
          ctx.moveTo(city.center.x - cityRadius, city.center.y + offset);
          ctx.lineTo(city.center.x + cityRadius, city.center.y + offset);
        }
      };

      ctx.setLineDash([]);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = streetWidth + 8;
      ctx.beginPath();
      ctx.arc(city.center.x, city.center.y, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = streetWidth;
      ctx.beginPath();
      ctx.arc(city.center.x, city.center.y, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      traceStreets(false);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = streetWidth + 8;
      ctx.stroke();
      ctx.beginPath();
      traceStreets(false);
      ctx.strokeStyle = '#263244';
      ctx.lineWidth = streetWidth;
      ctx.stroke();

      ctx.beginPath();
      traceStreets(true);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = avenueWidth + 8;
      ctx.stroke();
      ctx.beginPath();
      traceStreets(true);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = avenueWidth;
      ctx.stroke();

      if (showStreetMarkings) {
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([36, 28]);
        ctx.beginPath();
        ctx.arc(city.center.x, city.center.y, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        traceStreets(true);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const blockHalf = blockSize / 2;
      for (let row = -streetCount; row < streetCount; row++) {
        for (let col = -streetCount; col < streetCount; col++) {
          const blockCenterX = (col + 0.5) * streetSpacing;
          const blockCenterY = (row + 0.5) * streetSpacing;
          if (Math.hypot(
            Math.abs(blockCenterX) + blockHalf,
            Math.abs(blockCenterY) + blockHalf
          ) > Math.min(
            cityRadius - 12,
            ringRadius - streetWidth / 2 - 12
          )) continue;

          const x = city.center.x + blockCenterX - blockHalf;
          const y = city.center.y + blockCenterY - blockHalf;
          const buildingSize = blockSize - buildingInset * 2;
          if (detailedCity) {
            ctx.fillStyle = 'rgba(100, 116, 139, 0.55)';
            ctx.fillRect(x, y, blockSize, blockSize);
            ctx.fillStyle = (row + col) % 2 === 0 ? '#263449' : '#1e2b3d';
            ctx.fillRect(x + buildingInset, y + buildingInset, buildingSize, buildingSize);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + buildingInset, y + buildingInset, buildingSize, buildingSize);
            ctx.fillStyle = 'rgba(226, 232, 240, 0.3)';
            for (const windowOffset of [buildingInset + 12, buildingInset + 34, buildingInset + 56]) {
              ctx.fillRect(x + windowOffset, y + buildingInset + 14, 10, 8);
              ctx.fillRect(x + windowOffset, y + buildingInset + 48, 10, 8);
            }
            ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
            ctx.fillRect(x + blockSize / 2 - 7, y + buildingInset + 36, 14, 34);
          } else {
            ctx.fillStyle = (row + col) % 2 === 0 ? '#263449' : '#1e2b3d';
            ctx.fillRect(x + buildingInset, y + buildingInset, buildingSize, buildingSize);
          }
        }
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 3 / viewCamera.zoom;
      ctx.beginPath();
      ctx.arc(city.center.x, city.center.y, cityRadius, 0, Math.PI * 2);
      ctx.stroke();
      drawWorldLabel(
        ctx,
        viewCamera,
        { x: city.center.x, y: city.center.y + cityRadius + 44 },
        city.name,
        '#cbd5e1',
        30,
        2
      );
    }

    for (const dome of state.radarDomes) {
      if (!dome.active) continue;
      ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
      ctx.beginPath();
      ctx.arc(dome.position.x, dome.position.y, dome.scanRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(239, 68, 68, 0.58)';
      ctx.lineWidth = 2 / viewCamera.zoom;
      ctx.beginPath();
      ctx.arc(dome.position.x, dome.position.y, dome.scanRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.arc(dome.position.x, dome.position.y, dome.scanRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(248, 113, 113, 0.28)';
      ctx.beginPath();
      ctx.moveTo(dome.position.x, dome.position.y);
      ctx.arc(dome.position.x, dome.position.y, dome.scanRadius, dome.sweepAngle - 0.38, dome.sweepAngle + 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 180, 180, 0.9)';
      ctx.lineWidth = 2 / viewCamera.zoom;
      ctx.beginPath();
      ctx.moveTo(dome.position.x, dome.position.y);
      ctx.lineTo(
        dome.position.x + Math.cos(dome.sweepAngle) * dome.scanRadius,
        dome.position.y + Math.sin(dome.sweepAngle) * dome.scanRadius
      );
      ctx.stroke();
      ctx.restore();

      if (viewCamera.zoom >= 0.22) {
        ctx.save();
        ctx.translate(dome.position.x, dome.position.y);
        ctx.rotate(-0.08);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.7)';
        ctx.beginPath();
        ctx.ellipse(0, 3, 58, 31, 0, 0, Math.PI * 2);
        ctx.fill();

        for (const axleX of [-38, -16, 8, 32]) {
          for (const sideY of [-19, 19]) {
            ctx.fillStyle = '#0b1220';
            ctx.strokeStyle = '#64705a';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(axleX - 7, sideY - 5, 14, 10, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#475569';
            ctx.beginPath();
            ctx.arc(axleX, sideY, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.fillStyle = '#343f31';
        ctx.strokeStyle = '#8b9678';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-49, -16, 82, 32, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(-45, -11, 64, 22);
        ctx.fillStyle = '#4b5563';
        ctx.fillRect(23, -15, 27, 29);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(36, -10, 9, 8);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(47, -9, 5, 3);

        ctx.fillStyle = '#59644b';
        ctx.fillRect(-32, -27, 49, 12);
        ctx.strokeStyle = '#a3a98e';
        ctx.lineWidth = 1.5;
        for (let tube = 0; tube < 4; tube++) {
          ctx.save();
          ctx.translate(-20 + tube * 9, -27);
          ctx.rotate(-0.72);
          ctx.fillStyle = tube % 2 === 0 ? '#667258' : '#4b5745';
          ctx.fillRect(-3, -23, 7, 29);
          ctx.strokeRect(-3, -23, 7, 29);
          ctx.fillStyle = '#172033';
          ctx.fillRect(-2, -22, 5, 4);
          ctx.restore();
        }
        ctx.restore();
        drawWorldLabel(
          ctx,
          viewCamera,
          { x: dome.position.x, y: dome.position.y + 43 },
          '[S-400 SAM]',
          '#d4d8c5',
          10
        );
      }
    }

    for (const missile of state.activeSamMissiles) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (missile.trail.length > 1) {
        ctx.shadowColor = '#fb923c';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        missile.trail.forEach((point, index) => {
          if (index === 0) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x, point.y);
        });
        ctx.stroke();
        ctx.shadowBlur = 5;
        ctx.strokeStyle = 'rgba(255, 247, 237, 0.95)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(missile.x, missile.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.arc(missile.x, missile.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const zone of state.noFlyZones) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.2)';
      ctx.beginPath();
      ctx.arc(zone.center.x, zone.center.y, zone.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.8)';
      ctx.lineWidth = 2 / viewCamera.zoom;
      ctx.beginPath();
      ctx.arc(zone.center.x, zone.center.y, zone.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const target of state.targets) {
      if (target.destroyed || target.type !== 'CONVOY') continue;
      const heading = Math.atan2(target.velocity?.y ?? 0, target.velocity?.x ?? 1);
      ctx.save();
      ctx.translate(target.position.x, target.position.y);
      ctx.rotate(heading);

      if (viewCamera.zoom < 0.22) {
        const markerRadius = 7 / viewCamera.zoom;
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = markerRadius * 0.8;
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(markerRadius, 0);
        ctx.lineTo(0, -markerRadius * 0.65);
        ctx.lineTo(-markerRadius, 0);
        ctx.lineTo(0, markerRadius * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fff7ed';
        ctx.lineWidth = 1.5 / viewCamera.zoom;
        ctx.stroke();
      } else {
        ctx.shadowColor = 'rgba(251, 191, 36, 0.75)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#d97706';
        ctx.fillRect(-21, -10, 28, 20);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(7, -9, 14, 18);
        ctx.shadowBlur = 0;

        ctx.strokeStyle = '#fff7ed';
        ctx.lineWidth = 1.5 / viewCamera.zoom;
        ctx.strokeRect(-21, -10, 28, 20);
        ctx.strokeRect(7, -9, 14, 18);

        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(11, -6, 7, 12);
        ctx.fillStyle = '#111827';
        for (const wheelX of [-14, 0, 12]) {
          ctx.beginPath();
          ctx.arc(wheelX, -8, 2, 0, Math.PI * 2);
          ctx.arc(wheelX, 8, 2, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.shadowColor = '#fef3c7';
        ctx.shadowBlur = 7;
        ctx.fillStyle = '#fff7ed';
        ctx.beginPath();
        ctx.arc(19, -5, 2, 0, Math.PI * 2);
        ctx.arc(19, 5, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(-21, -16, 42, 3);
        ctx.fillStyle = target.health > 60 ? '#4ade80' : target.health > 30 ? '#facc15' : '#f87171';
        ctx.fillRect(-21, -16, 42 * Math.max(0, Math.min(100, target.health)) / 100, 3);
      }

      ctx.restore();
    }

    for (const bomb of state.activeBombs) {
      const progress = Math.max(0, Math.min(1, bomb.elapsed / bomb.duration));
      const targetRadius = 5 + (1 - progress) * 18;
      const pulse = 0.65 + (Math.sin(state.gameTime * 14) + 1) * 0.15;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = bomb.squadColor;
      ctx.lineWidth = 2 / viewCamera.zoom;
      ctx.beginPath();
      ctx.arc(bomb.targetX, bomb.targetY, targetRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bomb.targetX - targetRadius * 1.5, bomb.targetY);
      ctx.lineTo(bomb.targetX - targetRadius * 0.55, bomb.targetY);
      ctx.moveTo(bomb.targetX + targetRadius * 0.55, bomb.targetY);
      ctx.lineTo(bomb.targetX + targetRadius * 1.5, bomb.targetY);
      ctx.moveTo(bomb.targetX, bomb.targetY - targetRadius * 1.5);
      ctx.lineTo(bomb.targetX, bomb.targetY - targetRadius * 0.55);
      ctx.moveTo(bomb.targetX, bomb.targetY + targetRadius * 0.55);
      ctx.lineTo(bomb.targetX, bomb.targetY + targetRadius * 1.5);
      ctx.stroke();
      ctx.restore();

      const scale = 1 - 0.65 * progress;
      ctx.save();
      ctx.translate(bomb.x, bomb.y);
      ctx.scale(scale, scale);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.28)';
      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.lineTo(0, bomb.startY < bomb.targetY ? 44 : -44);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.32)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(-4, 7);
      ctx.lineTo(0, 15);
      ctx.lineTo(4, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    for (const explosion of state.explosions) {
      const progress = Math.max(0, Math.min(1, explosion.elapsed / explosion.duration));
      const fade = 1 - progress;
      const radius = explosion.maxRadius * Math.min(1, progress * 2);
      ctx.save();

      const shockwaveRadius = explosion.maxRadius * progress;
      ctx.globalAlpha = fade * 0.85;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3 / viewCamera.zoom;
      ctx.beginPath();
      ctx.arc(explosion.x, explosion.y, shockwaveRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = fade * 0.28;
      ctx.fillStyle = '#64748b';
      for (let puff = 0; puff < 6; puff++) {
        const angle = puff * Math.PI / 3 + progress * 0.7;
        const puffDistance = radius * 0.58;
        const puffRadius = 12 + progress * 13 + (puff % 2) * 5;
        ctx.beginPath();
        ctx.arc(
          explosion.x + Math.cos(angle) * puffDistance,
          explosion.y + Math.sin(angle) * puffDistance,
          puffRadius,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      ctx.globalAlpha = fade * 0.88;
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(explosion.x, explosion.y, Math.max(3, radius * 0.48), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(explosion.x, explosion.y, Math.max(2, radius * 0.25), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.arc(explosion.x, explosion.y, Math.max(1, radius * 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (showConvexHulls) {
      const drawHull = (points: Vector2D[], color: string) => {
        if (points.length === 0) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 2 / viewCamera.zoom;
        ctx.setLineDash([10 / viewCamera.zoom, 8 / viewCamera.zoom]);
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let index = 1; index < points.length; index++) {
          ctx.lineTo(points[index].x, points[index].y);
        }
        if (points.length > 2) ctx.closePath();
        if (points.length > 1) ctx.stroke();
        else {
          ctx.beginPath();
          ctx.arc(points[0].x, points[0].y, 14 / viewCamera.zoom, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      };
      drawHull(state.algorithmOverlays.alphaHull, '#38bdf8');
      drawHull(state.algorithmOverlays.bravoHull, '#facc15');
    }

    const leaders = state.drones.filter((drone) => drone.role === 'LEADER' && !drone.isDestroyed);
    if (overview) {
      for (const leader of leaders) {
        const isAlpha = leader.id.startsWith('alpha-');
        const color = isAlpha ? '#38bdf8' : '#facc15';
        ctx.save();
        ctx.translate(leader.position.x, leader.position.y);
        ctx.scale(1 / viewCamera.zoom, 1 / viewCamera.zoom);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.18 + (Math.sin(state.gameTime * 4) + 1) * 0.08;
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      for (const wingman of state.drones) {
        if (wingman.isDestroyed || wingman.role !== 'WINGMAN' || !wingman.squadLeaderId) continue;
        const leader = leaders.find((drone) => drone.id === wingman.squadLeaderId);
        if (!leader) continue;
        ctx.strokeStyle = wingman.squadLeaderId.startsWith('alpha-')
          ? 'rgba(56, 189, 248, 0.35)'
          : 'rgba(250, 204, 21, 0.35)';
        ctx.lineWidth = 1.5 / viewCamera.zoom;
        ctx.setLineDash([6 / viewCamera.zoom, 6 / viewCamera.zoom]);
        ctx.beginPath();
        ctx.moveTo(leader.position.x, leader.position.y);
        ctx.lineTo(wingman.position.x, wingman.position.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const drone of state.drones) {
        if (drone.isDestroyed) continue;
        const isLeader = drone.role === 'LEADER';
        const isAlphaSquad = drone.id.startsWith('alpha-') ||
          drone.squadLeaderId?.startsWith('alpha-') === true;
        const teamColor = isAlphaSquad ? '#38bdf8' : '#facc15';
        const scoutColor = isAlphaSquad ? '#8aa4bd' : '#c49a5e';

        ctx.save();
        ctx.translate(drone.position.x, drone.position.y);
        if (isLeader) {
          const pulse = 34 + Math.sin(state.gameTime * 4) * 2;
          const sweep = state.gameTime * 1.8;
          ctx.strokeStyle = isAlphaSquad ? 'rgba(56, 189, 248, 0.55)' : 'rgba(250, 204, 21, 0.55)';
          ctx.lineWidth = 2 / viewCamera.zoom;
          ctx.beginPath();
          ctx.arc(0, 0, pulse, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = teamColor;
          ctx.lineWidth = 3 / viewCamera.zoom;
          ctx.beginPath();
          ctx.arc(0, 0, pulse, sweep, sweep + Math.PI * 0.7);
          ctx.stroke();
        }

        ctx.rotate(drone.heading);
        ctx.scale(isLeader ? 1.25 : 0.72, isLeader ? 1.25 : 0.72);
        if (!isLeader) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
          ctx.strokeStyle = scoutColor;
          ctx.lineWidth = 2.5 / viewCamera.zoom;
          ctx.beginPath();
          ctx.moveTo(19, 0);
          ctx.lineTo(-12, -12);
          ctx.lineTo(-8, 0);
          ctx.lineTo(-12, 12);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (isAlphaSquad) {
          ctx.strokeStyle = teamColor;
          ctx.lineWidth = 5 / viewCamera.zoom;
          ctx.beginPath();
          ctx.moveTo(-18, -18); ctx.lineTo(18, 18);
          ctx.moveTo(18, -18); ctx.lineTo(-18, 18);
          ctx.stroke();
          ctx.fillStyle = teamColor;
          [-18, 18].forEach((rx) => [-18, 18].forEach((ry) => {
            ctx.beginPath();
            ctx.arc(rx, ry, 8, 0, Math.PI * 2);
            ctx.fill();
          }));
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.rect(-12, -12, 24, 24);
          ctx.fill();
          ctx.strokeStyle = teamColor;
          ctx.lineWidth = 3 / viewCamera.zoom;
          ctx.stroke();
        } else {
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = teamColor;
          ctx.lineWidth = 4 / viewCamera.zoom;
          ctx.beginPath();
          ctx.moveTo(26, 0);
          ctx.lineTo(-18, -19);
          ctx.lineTo(-11, 0);
          ctx.lineTo(-18, 19);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        if (isLeader) {
          drawWorldLabel(
            ctx,
            viewCamera,
            { x: drone.position.x, y: drone.position.y - 48 },
            `[LDR] ${drone.id.replace('alpha-', 'Alpha-').replace('bravo-', 'Bravo-')}`,
            teamColor,
            12
          );
        } else {
          drawWorldLabel(
            ctx,
            viewCamera,
            { x: drone.position.x, y: drone.position.y - 24 },
            drone.id.replace('alpha-', 'A-').replace('bravo-', 'B-').toUpperCase(),
            scoutColor,
            9
          );
        }

        const targetIds = new Set<string>();
        if (drone.targetId) targetIds.add(drone.targetId);
        for (const beam of drone.activeBeams) targetIds.add(beam.targetId);
        let renderedBeamCount = 0;
        for (const targetId of targetIds) {
          if (renderedBeamCount >= 3) break;
          const target = state.targets.find((candidate) => candidate.id === targetId && !candidate.destroyed);
          if (!target) continue;
          const distance = Math.hypot(
            target.position.x - drone.position.x,
            target.position.y - drone.position.y
          );
          const engagementRange = targetId === drone.targetId ? 400 : 350;
          if (distance > engagementRange) continue;
          ctx.strokeStyle = isAlphaSquad ? 'rgba(56, 189, 248, 0.85)' : 'rgba(250, 204, 21, 0.85)';
          ctx.lineWidth = 3 / viewCamera.zoom;
          ctx.beginPath();
          ctx.moveTo(drone.position.x, drone.position.y);
          ctx.lineTo(target.position.x, target.position.y);
          ctx.stroke();
          renderedBeamCount++;
        }
      }
    }

    if (overview) {
      for (const leader of leaders) {
        drawWorldLabel(
          ctx,
          viewCamera,
          { x: leader.position.x, y: leader.position.y - 24 },
          leader.id.startsWith('alpha-') ? 'ALPHA SQUAD' : 'BRAVO SQUAD',
          leader.id.startsWith('alpha-') ? '#38bdf8' : '#facc15',
          10
        );
      }
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const particle of state.particles) {
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [camera, state, showMstHighways, showConvexHulls]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const isPanning = event.button === 1 || event.button === 2 || (event.button === 0 && spacePressedRef.current);
    dragRef.current = {
      pointerId: event.pointerId,
      button: event.button,
      isPanning,
      startX: event.clientX,
      startY: event.clientY,
      cameraX: camera.x,
      cameraY: camera.y,
      moved: false,
    };
    if (isPanning) event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    const dragDistance = Math.hypot(deltaX, deltaY);
    if (dragDistance > 5) {
      drag.moved = true;
      if (drag.button === 0) drag.isPanning = true;
      if (drag.isPanning) setFollowDroneId(null);
    }
    if (!drag.isPanning) return;
    setCamera((previous) => {
      const nextZoom = previous.zoom;
      const nextX = drag.cameraX - deltaX / nextZoom;
      const nextY = drag.cameraY - deltaY / nextZoom;
      if (!Number.isFinite(nextZoom) || !Number.isFinite(nextX) || !Number.isFinite(nextY)) {
        return previous;
      }
      return clampCamera({ x: nextX, y: nextY, zoom: nextZoom });
    });
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.button === 0 && !drag.moved && !drag.isPanning) {
      const rect = event.currentTarget.getBoundingClientRect();
      const screenX = event.clientX - rect.left;
      const screenY = event.clientY - rect.top;
      const now = Date.now();
      const previousClick = lastClickRef.current;
      if (previousClick && now - previousClick.time <= DOUBLE_CLICK_DELAY_MS &&
          Math.hypot(screenX - previousClick.x, screenY - previousClick.y) <= 5) {
        if (pendingClickRef.current !== null) window.clearTimeout(pendingClickRef.current);
        pendingClickRef.current = null;
        lastClickRef.current = null;
      } else {
        lastClickRef.current = { time: now, x: screenX, y: screenY };
        if (pendingClickRef.current !== null) window.clearTimeout(pendingClickRef.current);
        const canvas = event.currentTarget;
        const viewCamera = clampCamera(camera);
        pendingClickRef.current = window.setTimeout(() => {
          onCanvasClick({
            x: viewCamera.x + (screenX - canvas.width / 2) / viewCamera.zoom,
            y: viewCamera.y + (screenY - canvas.height / 2) / viewCamera.zoom,
          });
          pendingClickRef.current = null;
          lastClickRef.current = null;
        }, DOUBLE_CLICK_DELAY_MS);
      }
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  const adjustZoom = (factor: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setCamera((previous) => zoomAroundPoint(
      previous,
      previous.zoom * factor,
      canvas.width / 2,
      canvas.height / 2,
      canvas.width,
      canvas.height
    ));
  };

  const resetView = () => {
    setFollowDroneId(null);
    const nextZoom = MIN_ZOOM;
    const nextX = WORLD_WIDTH / 2;
    const nextY = WORLD_HEIGHT / 2;
    if (!Number.isFinite(nextZoom) || !Number.isFinite(nextX) || !Number.isFinite(nextY)) return;
    setCamera(clampCamera({ x: nextX, y: nextY, zoom: nextZoom }));
  };

  const focusSquad = (leaderId: 'alpha-1' | 'bravo-2') => {
    const leader = state.drones.find((drone) => drone.id === leaderId && !drone.isDestroyed);
    if (!leader) return;
    const nextZoom = Math.max(camera.zoom, 1.35);
    const nextX = leader.position.x;
    const nextY = leader.position.y;
    if (!Number.isFinite(nextZoom) || !Number.isFinite(nextX) || !Number.isFinite(nextY)) return;
    setFollowDroneId(leaderId);
    setCamera(clampCamera({ x: nextX, y: nextY, zoom: nextZoom }));
  };

  const focusBase = () => {
    setFollowDroneId(null);
    const nextZoom = Math.max(camera.zoom, 1.15);
    if (!Number.isFinite(nextZoom)) return;
    setCamera(clampCamera({ x: HOME_BASE.x, y: HOME_BASE.y, zoom: nextZoom }));
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { dragRef.current = null; }}
        onContextMenu={(event) => event.preventDefault()}
        className="h-full w-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: 'none' }}
      />
      <div className="absolute bottom-24 right-4 z-40 flex flex-col items-end gap-2">
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900/90 shadow-xl backdrop-blur">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => adjustZoom(1.5)}
            className="h-10 w-11 border-b border-slate-700 text-xl font-bold text-slate-100 hover:bg-slate-800"
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => adjustZoom(1 / 1.5)}
            className="h-10 w-11 border-b border-slate-700 text-xl font-bold text-slate-100 hover:bg-slate-800"
          >
            −
          </button>
        </div>
        <div className="flex overflow-hidden rounded-lg border border-slate-700 bg-slate-900/90 shadow-xl backdrop-blur">
          <button
            type="button"
            onClick={resetView}
            className="border-r border-slate-700 px-2 py-2 text-[10px] font-bold uppercase tracking-wide text-cyan-300 hover:bg-slate-800"
          >
            Reset View
          </button>
          <button
            type="button"
            disabled={!alphaLeaderAlive}
            aria-pressed={followDroneId === 'alpha-1'}
            onClick={() => focusSquad('alpha-1')}
            className={`flex items-center gap-1.5 border-r px-2 py-2 text-[10px] font-bold uppercase tracking-wide transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
              followDroneId === 'alpha-1'
                ? 'border-cyan-300 bg-cyan-500/20 text-cyan-100 shadow-[inset_0_0_12px_rgba(34,211,238,0.2)]'
                : 'border-slate-700 text-sky-300 hover:bg-slate-800'
            }`}
          >
            {alphaLeaderAlive ? 'Focus Alpha' : 'Alpha KIA'}
            {followDroneId === 'alpha-1' && (
              <span className="rounded border border-cyan-300/60 bg-cyan-400/20 px-1 py-0.5 text-[8px] tracking-wider text-cyan-100">
                LIVE
              </span>
            )}
          </button>
          <button
            type="button"
            disabled={!bravoLeaderAlive}
            aria-pressed={followDroneId === 'bravo-2'}
            onClick={() => focusSquad('bravo-2')}
            className={`flex items-center gap-1.5 px-2 py-2 text-[10px] font-bold uppercase tracking-wide transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
              followDroneId === 'bravo-2'
                ? 'bg-amber-400/20 text-amber-100 shadow-[inset_0_0_12px_rgba(251,191,36,0.2)]'
                : 'text-amber-300 hover:bg-slate-800'
            }`}
          >
            {bravoLeaderAlive ? 'Focus Bravo' : 'Bravo KIA'}
            {followDroneId === 'bravo-2' && (
              <span className="rounded border border-amber-300/60 bg-amber-400/20 px-1 py-0.5 text-[8px] tracking-wider text-amber-100">
                LIVE
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={focusBase}
            className="border-l border-slate-700 px-2 py-2 text-[10px] font-bold uppercase tracking-wide text-emerald-300 transition-colors hover:bg-slate-800"
          >
            Focus Base
          </button>
        </div>
      </div>
    </div>
  );
}
