# MCU class site

One address for the four MCU classes (19203, 44201, 84202, 89154). A student types their student ID and gets
the page of their own class only.

- Address for students: `https://albertcosmo.github.io/mcu/`, which goes to `https://amcu.pages.dev/`
- Hosting: Cloudflare Pages project `amcu`, connected to this repository. Every push to `main` builds it again
  (build command `node mcu-site/build.mjs`, output folder `mcu-site/dist`).

**Changing a class page.** Edit `19203/index.html` and so on, as before. The build copies the four pages, so the new
site follows by itself. Quizzes, exams, the review page and PDFs stay on albertcosmo.github.io; the links go there.

**Adding or moving a student.** The class lists are not in this repository (it is public). They are in Cloudflare:
Storage & databases > KV > `mcu-roster` > key `roster`, as `{"19203": ["11234567", ...], ...}`. A change works within
about a minute. If a number is in two lists, the first class in the order above is opened.

**The teacher's ID.** An ID in the list `"teacher"` of the same key opens all four classes, with links between them at the top.
Letter case and spaces do not matter. Do not write it in this repository.

**What it protects.** A student ID is not a password: anyone who knows a classmate's ID can open that classmate's page. And
while the old class pages are on albertcosmo.github.io (or in this public repository), anyone with their address can open them.

**Taking the old pages down after the term.** The build reads them from this repository, so do not just delete them: this
site needs them. Move them, with this folder, to a private repository first, and connect the Cloudflare project to it.

Test: `node mcu-site/test.mjs`
