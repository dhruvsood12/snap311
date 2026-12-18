import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '../theme';

const STROKED = {
  pin: (
    <>
      <Path d="M12 21.2c-.3 0-.5-.1-.7-.3C10 19.600 5 14.400 5 9.600a7 7 0 0 1 14 0c0 4.800-5 10-6.300 11.300-.2.2-.4.3-.7.3z" />
      <Circle cx="12" cy="9.6" r="2.6" />
    </>
  ),
  back: <Path d="M14.5 4.5 7 12l7.5 7.5" />,
  chevron: <Path d="m9 5 7 7-7 7" />,
  chevronDown: <Path d="m5 9 7 7 7-7" />,
  chevronUp: <Path d="m5 15 7-7 7 7" />,
  upDown: <Path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" />,
  alert: (
    <>
      <Path d="M10.3 4.4 2.9 17.3a2 2 0 0 0 1.7 3h14.800a2 2 0 0 0 1.700-3L13.700 4.400a2 2 0 0 0-3.400 0z" />
      <Path d="M12 9.5v4.2" />
      <Path d="M12 16.9v.1" />
    </>
  ),
  retry: (
    <>
      <Path d="M19.5 12a7.5 7.5 0 1 1-2.600-5.700" />
      <Path d="M17.3 2.5v4.100h-4.100" />
    </>
  ),
  info: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 11.2v5" />
      <Path d="M12 7.8v.1" />
    </>
  ),
  check: <Path d="m5 12.5 4.5 4.5L19 7.5" />,
  close: <Path d="m7 7 10 10M17 7 7 17" />,
  camera: (
    <>
      <Path d="M4.5 7.8h2.300l1.300-1.900c.3-.4.7-.6 1.200-.6h5.400c.5 0 .9.2 1.200.6l1.300 1.900h2.300a2 2 0 0 1 2 2v7.900a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V9.800a2 2 0 0 1 2-2z" />
      <Circle cx="12" cy="13.4" r="3.5" />
    </>
  ),
  image: (
    <>
      <Rect x="3.5" y="5" width="17" height="14" rx="3" />
      <Circle cx="8.6" cy="9.8" r="1.5" />
      <Path d="m4 16.8 4.200-4c.6-.6 1.500-.6 2.100 0l3.700 3.500 1.700-1.600c.6-.6 1.500-.6 2.100 0l2.200 2.100" />
    </>
  ),
  language: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M3 12h18M12 3c2.600 2.400 3.900 5.400 3.900 9s-1.300 6.600-3.900 9c-2.600-2.400-3.900-5.400-3.900-9s1.300-6.600 3.900-9z" />
    </>
  ),
  locate: <Path d="M20.3 3.7 4 10.600c-.7.3-.6 1.200.1 1.400l6.300 1.600 1.600 6.300c.2.7 1.100.8 1.400.1z" />,
  map: <Path d="M9 4.5 3.500 6.700v12.800L9 17.300l6 2.200 5.500-2.200V4.500L15 6.700zM9 4.500v12.800M15 6.700v12.800" />,
  list: (
    <>
      <Path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <Path d="M4.5 6.5v.1M4.5 12v.1M4.5 17.5v.1" />
    </>
  ),
  building: <Path d="M3.8 9.2 12 4.200l8.200 5zM6 9.500v7M10 9.500v7M14 9.500v7M18 9.500v7M4.500 16.800h15M3.500 19.800h17" />,
  clock: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3.200 2" />
    </>
  ),
  copy: (
    <>
      <Rect x="8" y="8" width="12" height="13" rx="2.5" />
      <Path d="M5 15.5V5.500A2.500 2.500 0 0 1 7.500 3h7" />
    </>
  ),
  doc: <Path d="M7 3.5h7l4.500 4.500v10.500a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM14 3.500V8h4.500M8.500 12.500h7M8.500 16h5" />,
  arrowUpRight: <Path d="M7.5 16.5 16.500 7.500M9 7.500h7.500V15" />,
};

const FILLED = {
  pinFill: (
    <Path
      fillRule="evenodd"
      d="M12 2.5a7 7 0 0 0-7 7c0 4.800 5.300 10.300 6.500 11.500.3.300.7.300 1 0C13.700 19.800 19 14.300 19 9.500a7 7 0 0 0-7-7zm0 4.400a2.600 2.600 0 1 1 0 5.200 2.600 2.600 0 0 1 0-5.200z"
    />
  ),
  cameraFill: (
    <Path
      fillRule="evenodd"
      d="M4.5 7h1.900l1.100-1.600c.4-.6 1-.9 1.700-.9h5.600c.7 0 1.300.3 1.700.9L17.600 7h1.900A2.500 2.500 0 0 1 22 9.500v8a2.500 2.500 0 0 1-2.500 2.500h-15A2.500 2.500 0 0 1 2 17.500v-8A2.500 2.500 0 0 1 4.500 7zM12 9.400a3.900 3.900 0 1 0 0 7.800 3.900 3.900 0 0 0 0-7.800z"
    />
  ),
  mapFill: (
    <Path d="M2.8 7.3c0-.4.200-.7.600-.9l4.400-1.800v13.500l-3.900 1.600c-.5.2-1.100-.2-1.100-.7zM9.400 4.500l5.200 1.900v13.500l-5.200-1.900zM16.200 6.400l3.900-1.600c.5-.2 1.100.2 1.100.7v11.700c0 .4-.2.7-.6.9l-4.400 1.800z" />
  ),
  infoFill: (
    <Path
      fillRule="evenodd"
      d="M12 2.5a9.500 9.500 0 1 1 0 19 9.500 9.500 0 0 1 0-19zm0 4.200a1.200 1.200 0 1 0 0 2.400 1.200 1.200 0 0 0 0-2.400zm0 3.900c-.6 0-1 .4-1 1v5c0 .6.400 1 1 1s1-.4 1-1v-5c0-.6-.4-1-1-1z"
    />
  ),
  locateFill: <Path d="M20.3 3.7 4 10.600c-.7.3-.6 1.200.1 1.400l6.300 1.600 1.600 6.300c.2.7 1.100.8 1.400.1z" />,
  groupStreets: (
    <Path d="M10.4 3.5h3.200c.4 0 .8.3.9.7l3.400 11.300H6.100L9.500 4.200c.1-.4.5-.7.9-.7zM4.500 17.500h15a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z" />
  ),
  groupTraffic: (
    <Path
      fillRule="evenodd"
      d="M10 2.5h4a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3v-13a3 3 0 0 1 3-3zm2 2.700a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm0 5a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600zm0 5a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600z"
    />
  ),
  groupWater: <Path d="M12 2.8c.3 0 .6.100.8.400 3.100 3.900 5.700 7.300 5.700 10.800a6.500 6.500 0 0 1-13 0c0-3.500 2.600-6.900 5.700-10.800.2-.3.500-.4.8-.4z" />,
  groupCleanliness: (
    <Path d="M9.5 2.5h5a1 1 0 0 1 1 1v1h3.700a.9.9 0 0 1 0 1.800H4.800a.9.9 0 0 1 0-1.800h3.700v-1a1 1 0 0 1 1-1zM5.800 8h12.400l-.9 11.600a2 2 0 0 1-2 1.900H8.700a2 2 0 0 1-2-1.900z" />
  ),
  groupOther: <Path d="M12 2.5a6.800 6.800 0 0 1 1.100 13.500v4.500a1.100 1.100 0 0 1-2.200 0V16A6.800 6.800 0 0 1 12 2.500z" />,
};

export type IconName = keyof typeof STROKED | keyof typeof FILLED;

function isFilled(name: IconName): name is keyof typeof FILLED {
  return name in FILLED;
}

export function Icon({
  name,
  size = 18,
  color,
  strokeWidth = 1.8,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const { colors } = useTheme();
  const ink = color ?? colors.textMuted;
  if (isFilled(name)) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill={ink} stroke="none">
        {FILLED[name]}
      </Svg>
    );
  }
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={ink}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {STROKED[name]}
    </Svg>
  );
}
