import { useEffect, useState } from "react";

export function BackToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const controls = document.querySelector<HTMLElement>(".library-controls");
        setVisible(Boolean(controls && controls.getBoundingClientRect().bottom <= 0));
      });
    };

    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  if (!visible) return null;
  return (
    <button className="back-to-top" type="button" aria-label="返回页面顶部" title="返回页面顶部" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
      <span className="back-to-top-arrow" aria-hidden="true">↑</span>
      <span className="back-to-top-label" aria-hidden="true">top</span>
    </button>
  );
}
