// 🧷 للفحص بس: السماح بمتغيرات CSS (--d وغيرها) جوه style={{ }}
import 'react';
declare module 'react' {
  interface CSSProperties { [key: `--${string}`]: string | number | undefined }
}
