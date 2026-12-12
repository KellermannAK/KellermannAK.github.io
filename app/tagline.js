// The line under the site title changes every 30 seconds (owner: for viewers of a stream too).
(function () {
  const el = document.getElementById("tagline");
  if (!el) return;
  // Every genre has 1,000,000 songs (song seeds 0 .. 999,999); average song length in minutes,
  // measured over 60 songs per genre (Dec 2026). Played back to back: years of music.
  const SONGS = 1000000;
  const AVG_MIN = { techno: 5.93, house: 5.91, chillout: 5.42, speedbass: 4.37 };
  const playtime = () => {
    const g = window.TechnoGenre ? window.TechnoGenre.current() : { id: "techno", name: "Techno" };
    const years = (SONGS * (AVG_MIN[g.id] || 5.5)) / 60 / 24 / 365.25;
    const all = Object.values(AVG_MIN).reduce((a, b) => a + b, 0) * SONGS / 60 / 24 / 365.25;
    return `1,000,000 different ${g.name} songs – about ${Math.round(years)} years of music, nonstop. All genres together: ${Math.round(all)} years.`;
  };
  const lines = [
    () => "Completely algorithmically generated and synthesized. No samples. The music is not AI-generated – only this website is.",
    () => "No copyright – just music.",
    () => "Help us improve the music: tap 👍 or 👎 and leave a comment.",
    () => "Your comments are highly appreciated – every single one is read.",
    playtime,
    () => "Every sound is synthesized live from oscillators and noise. Nothing is recorded.",
    () => "Listen along at kellermannak.github.io",
    () => "No playlist, no loops from a library – the next song does not exist yet.",
  ];
  let i = 0;
  setInterval(() => {
    i = (i + 1) % lines.length;
    el.classList.add("fade");
    setTimeout(() => {
      el.textContent = lines[i]();
      el.classList.remove("fade");
    }, 600);
  }, 30000);
})();
