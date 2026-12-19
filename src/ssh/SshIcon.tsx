import { Image } from 'react-native';

// The native tint mask is a 4x raster of the shared SSH glyph.
export function SshIcon({ size, color }: { size: number; color: string }) {
  return <Image source={require('../../assets/ssh.png')} accessible={false}
    style={{ width: size, height: size, tintColor: color }} />;
}
