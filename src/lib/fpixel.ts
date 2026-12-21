import { META_PIXEL_ID, trackEvent, trackPageView } from './metaPixel';
import { META_PIXEL_ID as DEFAULT_META_PIXEL_ID } from '../config/metaPixel';

export { DEFAULT_META_PIXEL_ID, META_PIXEL_ID };
export const FB_PIXEL_ID: string = META_PIXEL_ID;

/**
 * Triggers a standard Meta Pixel PageView event.
 */
export const pageview = (eventId?: string): void => {
  trackPageView(eventId ? { eventID: eventId } : undefined);
};

/**
 * Triggers a standard Meta Pixel event with optional deduplication eventID.
 */
export const event = (
  name: string,
  options: Record<string, any> = {},
  eventId?: string
): void => {
  trackEvent(name, options, eventId ? { eventID: eventId } : undefined);
};
