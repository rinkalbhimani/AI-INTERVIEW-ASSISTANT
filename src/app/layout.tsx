import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <head>
        <title>AI Live Voice Assistant</title>
        <meta
          name="description"
          content="Minimal real-time voice assistant for live transcription, question detection, and concise AI-suggested answers."
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var o=new MutationObserver(function(m){for(var i=0;i<m.length;i++){var t=m[i].target;if(t&&t.removeAttribute){if(t.hasAttribute('bis_skin_checked'))t.removeAttribute('bis_skin_checked');if(t.hasAttribute('bis_register'))t.removeAttribute('bis_register');}}});o.observe(document.documentElement,{attributes:true,attributeFilter:['bis_skin_checked','bis_register'],subtree:true});window.addEventListener('load',function(){setTimeout(function(){o.disconnect();},2000);},{once:true});}catch(e){}})();`,
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-full bg-[#0f1115] text-gray-100"
      >
        {children}
      </body>
    </html>
  );
}
