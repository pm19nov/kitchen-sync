/** Line-style weather icons (24×24 grid) and the WMO weather-code mapping Open-Meteo uses. */
import { svg } from './dom.js';

type IconName = 'sun' | 'moon' | 'partly' | 'partlyNight' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';

const paths: Record<IconName, string> = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  partly:
    '<path d="M12 2v2M4.9 4.9l1.4 1.4M2 12h2M19.1 4.9l-1.4 1.4"/><path d="M8 12a4 4 0 0 1 7.5-2"/><path d="M17.5 19H9a5 5 0 1 1 4.6-7H15a3.5 3.5 0 0 1 2.5 7z"/>',
  partlyNight: '<path d="M14.5 3.5a5 5 0 0 0 6 6A5 5 0 0 1 14 12"/><path d="M17.5 19H9a5 5 0 1 1 4.6-7H15a3.5 3.5 0 0 1 2.5 7z"/>',
  cloud: '<path d="M17.5 19H8a6 6 0 1 1 5.7-7.9H15a4 4 0 0 1 2.5 7.9z"/>',
  fog: '<path d="M17.5 14H8a5 5 0 1 1 4.8-6.4H14a3.3 3.3 0 0 1 3.5 6.4z"/><path d="M4 18h16M7 21h10"/>',
  rain: '<path d="M17.5 15H8a5 5 0 1 1 4.8-6.4H14a3.3 3.3 0 0 1 3.5 6.4z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  snow: '<path d="M17.5 15H8a5 5 0 1 1 4.8-6.4H14a3.3 3.3 0 0 1 3.5 6.4z"/><path d="M8 19h.01M12 19h.01M16 19h.01M10 22h.01M14 22h.01"/>',
  storm: '<path d="M17.5 15H8a5 5 0 1 1 4.8-6.4H14a3.3 3.3 0 0 1 3.5 6.4z"/><path d="M13 16l-3 4h4l-3 4"/>',
};

export interface WeatherLook {
  icon: IconName;
  label: string;
}

export function describeWeather(code: number, isDay = true): WeatherLook {
  if (code === 0) return { icon: isDay ? 'sun' : 'moon', label: 'Clear' };
  if (code === 1 || code === 2) return { icon: isDay ? 'partly' : 'partlyNight', label: 'Partly cloudy' };
  if (code === 3) return { icon: 'cloud', label: 'Cloudy' };
  if (code === 45 || code === 48) return { icon: 'fog', label: 'Fog' };
  if ((code >= 51 && code <= 57) || (code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { icon: 'rain', label: code <= 57 ? 'Drizzle' : 'Rain' };
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: 'snow', label: 'Snow' };
  if (code >= 95) return { icon: 'storm', label: 'Thunderstorm' };
  return { icon: 'cloud', label: 'Cloudy' };
}

export function weatherIcon(code: number, isDay: boolean, size: number): SVGSVGElement {
  const { icon, label } = describeWeather(code, isDay);
  const el = svg(
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" role="img">${paths[icon]}</svg>`,
  );
  el.setAttribute('aria-label', label);
  return el;
}

/** The small arrow Apple uses for "current location". */
export function locationArrow(): SVGSVGElement {
  return svg(
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.6 3.4 3.9 10.6c-.8.3-.7 1.5.1 1.7l6.7 1.6 1.6 6.7c.2.8 1.4.9 1.7.1l7.2-16.7c.3-.7-.4-1.3-1-1z"/></svg>',
  );
}
