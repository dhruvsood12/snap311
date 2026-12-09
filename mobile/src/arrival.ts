export type Arrival = 'report';

let pending: Arrival | null = null;

export function arriveAt(screen: Arrival) {
  pending = screen;
}

export function takeArrival(screen: Arrival): boolean {
  if (pending !== screen) {
    return false;
  }
  pending = null;
  return true;
}
