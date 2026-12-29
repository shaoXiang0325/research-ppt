'use strict';
// Ten groups of eight. These input examples exercise the syntax inventory;
// they do not constitute visual or manual PowerPoint verification.
const supported = String.raw`
\mathbf y=\operatorname{LN}(\mathbf z_L^0)
\mathbf{z}'_\ell=\operatorname{MSA}(\operatorname{LN}(\mathbf{z}_{\ell-1}))+\mathbf{z}_{\ell-1}
\mathbf{z}_\ell=\operatorname{MLP}(\operatorname{LN}(\mathbf{z}'_\ell))+\mathbf{z}'_\ell
\mathbf{E}\in\mathbb{R}^{(P^2\cdot C)\times D}
x_p^i\mathbf{E}+\mathbf{E}_{\mathrm{pos}}
N=\frac{HW}{P^2}
\operatorname{Attention}(Q,K,V)=\operatorname{softmax}\left(\frac{QK^\top}{\sqrt{d_k}}\right)V
\mathbf{z}_0=[x_{\text{class}},x_p^1E,\ldots,x_p^NE]+E_{\text{pos}}

x+y=z
\pi r^2=A
\alpha_1+\beta_2=\gamma
a_{ij}^{(k+1)}=b_i^k
x^2+y^2=z^2
e^{i\pi}+1=0
\mu=\mu_0\pm\Delta\mu
\epsilon \leq \varepsilon < \delta

y=\frac{x+1}{x-1}
\frac12+\frac13=\frac56
\frac{a}{\frac{b}{c}}
z=\dfrac{-b\pm\sqrt{b^2-4ac}}{2a}
\sqrt[3]{x^2+y^2}
\sqrt{1+\sqrt{1+t^2}}
\tfrac{1}{2}\sqrt{\frac{a}{b}}
\binom{n}{k}=\frac{n!}{k!(n-k)!}

\sum_{i=1}^{n} a_i
\prod_{i=1}^n(1-p_i)
\int_0^1 f(t)\,dt
\int_{-\infty}^{\infty} e^{-x^2}dx=\sqrt{\pi}
\iint_D f(x,y)\,dx\,dy
\oint_C \mathbf{F}\cdot d\mathbf{r}
\sum_{i=1}^{n}\sum_{j=1}^{m}x_{ij}
\mathcal{L}=-\sum_c y_c\log p_c

\vec{u}+\vec{v}=\vec{w}
\hat{\theta}=\arg\min_\theta f(\theta)
\bar{x}=\frac{1}{n}\sum_i x_i
\dot{x}=\frac{dx}{dt}
\ddot{x}=-\omega^2 x
\tilde{\alpha}\approx\alpha
\overline{a+b}=\bar a +\bar b
\underline{u}+\widehat{ABC}

\begin{matrix}a&b\\c&d\end{matrix}
\begin{pmatrix}1&2\\3&4\end{pmatrix}
A=\begin{bmatrix}x_1&x_2\\y_1&y_2\end{bmatrix}
\begin{vmatrix}a&b\\c&d\end{vmatrix}=ad-bc
\begin{Bmatrix}x&y\\z&w\end{Bmatrix}
\begin{Vmatrix}x\\y\end{Vmatrix}
I_3=\begin{pmatrix}1&0&0\\0&1&0\\0&0&1\end{pmatrix}
v=\begin{bmatrix}\alpha\\\beta\\\gamma\end{bmatrix}

\begin{aligned}a&=b+c\\&=d\end{aligned}
\begin{aligned}x&=t^2\\y&=2t\end{aligned}
\begin{aligned}a&=b & c&=d\\e&=f & g&=h\end{aligned}
\begin{cases}x&x>0\\0&x\le0\end{cases}
f(x)=\begin{cases}1&x\in A\\0&\text{otherwise}\end{cases}
\begin{gathered}x+y=2\\x-y=0\end{gathered}
\left\langle x,y\right\rangle=x^\top y
\left\lVert x\right\rVert_2=\sqrt{\sum_i x_i^2}

\lim_{x\to 0}\frac{\sin x}{x}=1
\sin^2 x+\cos^2 x=1
\log_a b=\frac{\ln b}{\ln a}
\exp(i\theta)=\cos\theta+i\sin\theta
\max_{i} x_i-\min_i x_i
\nabla f=\left(\frac{\partial f}{\partial x},\frac{\partial f}{\partial y}\right)
\mathbb{E}[X]=\sum_x xP(x)
\Pr(A\mid B)=\frac{\Pr(A\cap B)}{\Pr(B)}

A\cup B=B\cup A
A\subseteq B\Rightarrow A\cap B=A
\forall x\in \mathbb R,\quad x^2\ge0
x\notin S
\exists y\in\mathbb{N}
\varnothing\subseteq A
A\otimes B \neq B\otimes A
\bigcup_{i=1}^n A_i

\text{Top-1}=88.55\%
\operatorname{Var}(X)=E[X^2]-E[X]^2
\mathrm{MSE}=\frac1n\sum_i(y_i-\hat y_i)^2
\mathcal{F} : \mathbb{R}^n\to\mathbb{R}^m
t=3\,\mathrm{ms}
\mathbf{X}\in\mathbb R^n
\text{accuracy}=\frac{\text{correct}}{\text{total}}
\frac{\Delta x}{\Delta t}\longrightarrow v
`
  .trim()
  .split(/\n+/);
const unsupported = [
  '',
  'a^',
  'x__i',
  '\\frac{1}',
  '\\sqrt[3{x}',
  'a_{b',
  '{{{{}',
  '\\unknown{z}',
  'a & b',
  'x%ignored',
  '\\def\\x{x}\\x',
  '\\let\\y=x',
  '\\require{html}',
  '\\href{a}{X}',
  '\\includegraphics{foo}',
  '\\class{red}{x}',
  '\\htmlId{x}{y}',
  '\\input{a}',
  '\\begin{matrix}x',
  '\\begin{array}{cc}x&y\\end{array}',
];
module.exports = { supported, unsupported };
