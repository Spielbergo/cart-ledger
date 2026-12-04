export interface Offer {
  pay: number;
  tip: number; // part of pay
  km: number;
  returnKm: number;
  items: number;
  orders: number;
}

export interface Rules {
  costPerKm: number;
  minHourly: number;
  minPerKm: number;
  minutesPerItem: number;
  driveSpeed: number;
  minutesPerOrder: number;
}

export type Verdict = 'take' | 'borderline' | 'skip';

/** A target missed by more than this share means skip rather than borderline. */
const MARGIN = 0.8;

export function checkOffer(o: Offer, r: Rules) {
  const km = o.km + o.returnKm;
  const vehicleCost = km * r.costPerKm;
  const net = o.pay - vehicleCost;
  const minutes = (r.driveSpeed > 0 ? (km / r.driveSpeed) * 60 : 0) + o.items * r.minutesPerItem + o.orders * r.minutesPerOrder;
  const hourly = minutes > 0 ? net / (minutes / 60) : null;
  const perKm = km > 0 ? net / km : null;
  // 1 means the target is exactly met. A target of 0 is switched off.
  const scores = [
    hourly !== null && r.minHourly > 0 ? hourly / r.minHourly : null,
    perKm !== null && r.minPerKm > 0 ? perKm / r.minPerKm : null,
  ].filter((x): x is number => x !== null);
  const worst = scores.length ? Math.min(...scores) : 1;
  const verdict: Verdict = net <= 0 || worst < MARGIN ? 'skip' : worst < 1 ? 'borderline' : 'take';
  // Lowest pay that would meet both targets.
  const needed = vehicleCost + Math.max((r.minHourly * minutes) / 60, r.minPerKm * km);
  return { km, vehicleCost, net, minutes, hourly, perKm, verdict, needed, netWithoutTip: net - o.tip };
}
