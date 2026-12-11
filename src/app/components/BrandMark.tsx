export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 6.5C4 5.11929 5.11929 4 6.5 4H14.5L4 14.5V6.5Z"
        fill="#C83E28"
      />
      <path
        d="M20 17.5C20 18.8807 18.8807 20 17.5 20H9.5L20 9.5V17.5Z"
        fill="#E56B55"
      />
      <path
        d="M17.5 4H16.2L4 16.2V17.5C4 18.8807 5.11929 20 6.5 20H7.8L20 7.8V6.5C20 5.11929 18.8807 4 17.5 4Z"
        fill="#C83E28"
        fillOpacity="0.22"
      />
    </svg>
  );
}
