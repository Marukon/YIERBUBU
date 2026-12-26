import { isBeihaiBearColor, type OverEarColor } from './accessories';
import { drawAirPodsMaxCups, drawAirPodsMaxHeadband } from './airpodsMax';
import { drawBeihaiBearBand, drawBeihaiBearCups } from './beihaiBear';

// 头戴式耳机共用同一组头部坐标、开合和转头参数。前后两层由角色的耳朵和脸分隔。
export function drawHeadphoneBand(
  ctx: CanvasRenderingContext2D, color: OverEarColor, spread = 0, turn = 0, sceneTransform?: DOMMatrix,
  farCupBehind = 0,
): void {
  if (isBeihaiBearColor(color)) drawBeihaiBearBand(ctx, color, spread, turn, sceneTransform);
  else drawAirPodsMaxHeadband(ctx, color, spread, turn, farCupBehind);
}

export function drawHeadphoneCups(
  ctx: CanvasRenderingContext2D, color: OverEarColor, spread = 0, shadow = true, turn = 0,
  farCupBehind = 0,
): void {
  if (isBeihaiBearColor(color)) drawBeihaiBearCups(ctx, color, spread, shadow, turn);
  else drawAirPodsMaxCups(ctx, color, spread, shadow, turn, farCupBehind);
}
