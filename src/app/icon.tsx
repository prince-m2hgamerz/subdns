import { ImageResponse } from "next/og";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#121317",
          borderRadius: "112px",
        }}
      >
        <svg
          width="272"
          height="272"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M12 4L20 19H4L12 4Z"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="14" r="1.6" fill="#5cc6fc" />
        </svg>
      </div>
    ),
    {
      ...size,
    },
  );
}
