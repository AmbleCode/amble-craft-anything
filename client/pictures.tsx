import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import type { PluginTheme } from '@amble/plugin';
import { Button, Chip, Field, type CraftStyles } from './ui';

const PICTURE_TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
let nextId = 1;

export interface PictureDraft {
  id: string;
  name: string;
  data?: string;
  path?: string;
}

interface PickableFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

interface DocumentGlobals {
  document?: {
    createElement(tag: 'input'): {
      type: string;
      multiple: boolean;
      accept: string;
      files: ArrayLike<PickableFile> | null;
      onchange: (() => void) | null;
      click(): void;
    };
  };
  btoa?: (data: string) => string;
}

function globals(): DocumentGlobals {
  return globalThis as unknown as DocumentGlobals;
}

function extension(name: string): string {
  const at = name.lastIndexOf('.');
  return at >= 0 ? name.slice(at + 1).toLowerCase() : '';
}

async function toBase64(file: PickableFile): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  const encode = globals().btoa;
  if (!encode) throw new Error('This device cannot read the picked picture.');
  return encode(binary);
}

/** Pictures picked for a Make request, a project message, a note or project references. */
export function PicturePicker({
  pictures,
  onChange,
  placeholder,
  theme,
  styles,
  disabled = false,
}: {
  pictures: PictureDraft[];
  onChange: (next: PictureDraft[]) => void;
  placeholder?: string;
  theme: PluginTheme;
  styles: CraftStyles;
  disabled?: boolean;
}) {
  const [typedPath, setTypedPath] = useState('');
  const [error, setError] = useState<string | null>(null);
  const web = Platform.OS === 'web' && typeof globals().document?.createElement === 'function';

  const addDrafts = (items: PictureDraft[]) => {
    const next = [...pictures];
    for (const item of items) {
      if (next.length >= 8) {
        setError('Add up to 8 pictures at a time.');
        break;
      }
      const same = next.some((existing) => (item.path && existing.path === item.path) || (item.data && existing.name === item.name && existing.data === item.data));
      if (!same) next.push(item);
    }
    onChange(next);
  };

  const pickFiles = () => {
    const doc = globals().document;
    if (!doc) return;
    const input = doc.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return;
      void (async () => {
        try {
          const drafts: PictureDraft[] = [];
          for (const file of files) {
            if (!PICTURE_TYPES.includes(extension(file.name))) {
              setError(file.name + ' is not a PNG, JPEG, WebP or GIF picture.');
              continue;
            }
            if (file.size > MAX_PICTURE_BYTES) {
              setError(file.name + ' is over 20 MB; choose a smaller picture or a JPEG.');
              continue;
            }
            drafts.push({ id: String(nextId++), name: file.name, data: await toBase64(file) });
          }
          if (drafts.length > 0) setError(null);
          addDrafts(drafts);
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      })();
    };
    input.click();
  };

  const addPath = () => {
    const trimmed = typedPath.trim();
    if (!trimmed) return;
    if (!PICTURE_TYPES.includes(extension(trimmed))) {
      setError('That path is not a PNG, JPEG, WebP or GIF picture.');
      return;
    }
    setError(null);
    addDrafts([{ id: String(nextId++), name: trimmed.split(String.fromCharCode(92)).join('/').split('/').pop() || trimmed, path: trimmed }]);
    setTypedPath('');
  };

  return (
    <View style={styles.col}>
      {pictures.length > 0 ? (
        <View style={styles.wrap}>
          {pictures.map((picture) => (
            <Chip
              key={picture.id}
              label={picture.name + ' ×'}
              selected
              onPress={() => onChange(pictures.filter((item) => item.id !== picture.id))}
              theme={theme}
              styles={styles}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.row}>
        {web ? (
          <Button label='Add pictures' icon='Image' compact disabled={disabled} onPress={pickFiles} theme={theme} styles={styles} />
        ) : null}
        <Field
          value={typedPath}
          onChangeText={setTypedPath}
          placeholder={placeholder ?? 'Or a picture path on this computer'}
          theme={theme}
          styles={styles}
          style={{ flex: 1 }}
        />
        <Button label='Add path' compact disabled={disabled || !typedPath.trim()} onPress={addPath} theme={theme} styles={styles} />
      </View>
      {error ? <Text style={styles.danger}>{error}</Text> : null}
      <Text style={styles.tiny}>PNG, JPEG, WebP or GIF, up to 20 MB each. Screenshots help the builder match the look.</Text>
    </View>
  );
}
