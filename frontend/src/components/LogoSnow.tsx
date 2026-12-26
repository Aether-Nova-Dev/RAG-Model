/** A cap of snow with small icicles, resting on the 60 px logo of the login page. */
export default function LogoSnow() {
  return (
    <span className="logo-snow" aria-hidden="true" data-testid="logo-snow">
      <svg className="logo-snow__cap" viewBox="0 0 60 60" width="60" height="60">
        <path d="M-2 15 C-2 4 4 -3 12 -4.5 C18 -7.5 24 -5.5 30 -7 C37 -8.5 42 -5 48 -4.5 C56 -3 62 4 62 15 C60 19 57 13 54 11 C50 8.5 49 14 45.5 13 C42 12 41 7.5 37 8 C33 8.5 33.5 14 29 13.5 C25 13 24 8 20 8.5 C16 9 15.5 15 11.5 13 C8 11.5 6 9 3.5 12 C1.5 14.5 -1 19 -2 15 Z" />
      </svg>
    </span>
  );
}
