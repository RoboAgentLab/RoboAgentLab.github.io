// Single-instance MuJoCo 3.4.0 bindings for a dedicated Web Worker.
// The operational space controller follows DexJoCo v1.1 controllers.py (MIT).
#include <math.h>
#include <stdlib.h>
#include <emscripten/emscripten.h>
#include <mujoco/mujoco.h>

#define API EMSCRIPTEN_KEEPALIVE
// MuJoCo's in-memory MJB reader, private to this pinned version.
mjModel* mj_loadModelBuffer(const void*, int);
static mjModel *m;
static mjData *d;
static double *mass, *jac;

API void cleanup(void) {
  if (d) mj_deleteData(d);
  if (m) mj_deleteModel(m);
  free(mass);
  free(jac);
  mass = jac = NULL;
  m = NULL;
  d = NULL;
}

API int load_model(const void *bytes, int len) {
  cleanup();
  m = mj_loadModelBuffer(bytes, len);
  if (!m) return 0;
  d = mj_makeData(m);
  mass = malloc(m->nv * m->nv * sizeof(double));
  jac = malloc(6 * m->nv * sizeof(double));
  if (!d || !mass || !jac) {
    cleanup();
    return 0;
  }
  return mj_version();
}

API void reset_data(void) { mj_resetData(m, d); }
API void fwd(void) { mj_forward(m, d); }
API void advance(void) { mj_step(m, d); }
API void set_clock(double t) { d->time = t; }
API double clock_value(void) { return d->time; }
API int ncon(void) { return d->ncon; }

#define ACCESS(field, n) \
  API void *ptr_##field(void) { return d->field; } \
  API int len_##field(void) { return n; }
ACCESS(qpos, m->nq)
ACCESS(qvel, m->nv)
ACCESS(qacc_warmstart, m->nv)
ACCESS(ctrl, m->nu)
ACCESS(act, m->na)
ACCESS(mocap_pos, 3*m->nmocap)
ACCESS(mocap_quat, 4*m->nmocap)
ACCESS(eq_active, m->neq)
ACCESS(xpos, 3*m->nbody)
ACCESS(xmat, 9*m->nbody)
ACCESS(site_xpos, 3*m->nsite)
ACCESS(site_xmat, 9*m->nsite)
ACCESS(geom_xpos, 3*m->ngeom)
ACCESS(geom_xmat, 9*m->ngeom)
ACCESS(sensordata, m->nsensordata)

API double *contact_info(int i) {
  static double out[7];
  if (i<0 || i>=d->ncon) return NULL;
  const mjContact *c = d->contact + i;
  double force[6];
  mj_contactForce(m, d, i, force);
  out[0] = c->geom[0];
  out[1] = c->geom[1];
  out[2] = c->dist;
  out[3] = force[0];
  mju_mulMatTVec3(out+4, c->frame, force);
  return out;
}

// Symmetric Jacobi eigensolver for the 6x6 task inertia near a singularity.
// Apply pinv(A, rcond=1e-2) directly to b.
static void pseudoinverse(double *A, double *b, double *x) {
  double V[36], largest=0;
  mju_eye(V, 6);
  for (int pass=0; pass<40; pass++) {
    int changed=0;
    for (int p=0; p<5; p++) for (int q=p+1; q<6; q++) {
      double ac=A[6*p+q], a=A[7*p], c=A[7*q];
      if (fabs(ac)<1e-15*(fabs(a)+fabs(c)+1)) continue;
      changed=1;
      double t0=(c-a)/(2*ac);
      double t=copysign(1.0, t0)/(fabs(t0)+hypot(1, t0));
      double co=1/sqrt(1+t*t), si=t*co;
      for (int k=0; k<6; k++) {
        if (k!=p && k!=q) {
          double v=A[6*k+p], w=A[6*k+q];
          A[6*k+p]=A[6*p+k]=co*v-si*w;
          A[6*k+q]=A[6*q+k]=si*v+co*w;
        }
        double v=V[6*k+p], w=V[6*k+q];
        V[6*k+p]=co*v-si*w;
        V[6*k+q]=si*v+co*w;
      }
      A[7*p]=a-t*ac;
      A[7*q]=c+t*ac;
      A[6*p+q]=A[6*q+p]=0;
    }
    if (!changed) break;
  }
  double r[6];
  mju_mulMatTVec(r, V, b, 6, 6);
  for (int i=0;i<6;i++) largest=fmax(largest,fabs(A[7*i]));
  for (int i=0;i<6;i++) r[i]=fabs(A[7*i])>largest*.01 ? r[i]/A[7*i] : 0;
  mju_mulMatVec(x, V, r, 6, 6);
}

API void mass_matrix(void) { mj_fullM(m, mass, d->qM); }
API int opspace(int offset, int actuator, int site, int mocap) {
  if (offset<0 || offset+7>m->nv || actuator<0 || actuator+7>m->nu ||
      site<0 || site>=m->nsite || mocap<0 || mocap>=m->nmocap) return 0;
  const double home[7]={0,-.785,0,-2.35,0,1.57,mjPI/4};
  double M[49], J[42], Y[42], A[36], factor[36], b[6], x[6], rest[7];
  double q[4], inv[4], err[4];
  mj_jacSite(m,d,jac,jac+3*m->nv,site);
  for (int j=0;j<7;j++) {
    mju_copy(M+7*j,mass+(offset+j)*m->nv+offset,7);
    rest[j]=.5*(home[j]-d->qpos[offset+j])-8*sqrt(.5)*d->qvel[offset+j];
  }
  if (mju_cholFactor(M,7,1e-14)<7) return 0;
  mju_sub3(b,d->mocap_pos+3*mocap,d->site_xpos+3*site);
  mju_mat2Quat(q,d->site_xmat+9*site);
  mju_negQuat(inv,q);
  mju_mulQuat(err,d->mocap_quat+4*mocap,inv);
  mju_quat2Vel(b+3,err,1);
  for (int i=0;i<6;i++) {
    mju_copy(J+i*7,jac+i*m->nv+offset,7);
    mju_cholSolve(Y+7*i,M,J+7*i,7);
    double k=i<3 ? 400 : 200;
    b[i]=k*b[i]-8*sqrt(k)*mju_dot(J+7*i,d->qvel+offset,7)-mju_dot(Y+7*i,rest,7);
  }
  mju_mulMatMatT(A,Y,J,6,7,6);
  mju_copy(factor,A,36);
  int rank=mju_cholFactor(factor,6,1e-14);
  double prod=1;
  for (int i=0;i<6;i++) prod*=factor[i*7];
  if (rank==6 && prod*prod>=.01) mju_cholSolve(x,factor,b,6);
  else pseudoinverse(A,b,x);
  mju_mulMatTVec(d->ctrl+actuator,J,x,6,7);
  for (int j=0;j<7;j++) d->ctrl[actuator+j]+=rest[j]+d->qfrc_bias[offset+j];
  return 1;
}
