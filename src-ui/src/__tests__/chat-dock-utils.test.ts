import { describe, expect, test } from 'vitest';
import {
  snapDockHeight,
  splitWorkingDirectoryPath,
} from '../components/chat-dock/chat-dock-utils';

describe('chat-dock-utils', () => {
  describe('snapDockHeight (mobile bottom-sheet snap points)', () => {
    const VIEWPORT = 800;
    const TOOLBAR = 46;

    test('collapses to the peek bar when dragged below the threshold', () => {
      expect(snapDockHeight(100, VIEWPORT, TOOLBAR)).toEqual({
        type: 'collapse',
      });
      expect(snapDockHeight(139, VIEWPORT, TOOLBAR)).toEqual({
        type: 'collapse',
      });
    });

    test('snaps to half screen when released nearer to half', () => {
      expect(snapDockHeight(350, VIEWPORT, TOOLBAR)).toEqual({
        type: 'height',
        height: 400,
      });
      expect(snapDockHeight(500, VIEWPORT, TOOLBAR)).toEqual({
        type: 'height',
        height: 400,
      });
    });

    test('snaps to full screen (viewport minus toolbar) when released high', () => {
      expect(snapDockHeight(700, VIEWPORT, TOOLBAR)).toEqual({
        type: 'height',
        height: VIEWPORT - TOOLBAR,
      });
    });

    test('ties go to the half snap', () => {
      const half = 400;
      const full = VIEWPORT - TOOLBAR;
      const midpoint = (half + full) / 2;
      expect(snapDockHeight(midpoint, VIEWPORT, TOOLBAR)).toEqual({
        type: 'height',
        height: half,
      });
    });
  });

  test('splitWorkingDirectoryPath trims trailing slashes and preserves parent paths', () => {
    expect(
      splitWorkingDirectoryPath('/Users/brian/dev/workspace/project/'),
    ).toEqual({
      parentPath: '/Users/brian/dev/workspace/',
      leafName: 'project',
      hasWorkingDirectory: true,
    });
  });

  test('splitWorkingDirectoryPath handles missing directories', () => {
    expect(splitWorkingDirectoryPath(null)).toEqual({
      parentPath: '',
      leafName: '',
      hasWorkingDirectory: false,
    });
  });
});
