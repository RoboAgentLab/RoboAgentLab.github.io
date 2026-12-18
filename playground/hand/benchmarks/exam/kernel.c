// Single-instance bindings for DexHand. One worker owns both MuJoCo and CPython.
// The additional API copies a read-only snapshot after each substep. During
// scoring only control targets and the benchmark's paper-shell forces go in.
#include "../dex.c"

static double *packet;
static size_t capacity;
static double *space(int n) {
  if ((size_t)n > capacity) {
    capacity = n + 1024;
    free(packet);
    packet = malloc(capacity*sizeof(*packet));
    if (!packet) abort();
  }
  return packet;
}

API double *exam_data(int mode) {
  if (mode == 1) mj_step(m, d);
  else if (mode == 2) mj_forward(m, d);
  else if (mode == 3) mj_kinematics(m, d);
  else if (mode == 4) mj_flex(m, d);
  int n = 4 + mjNWARNING + m->nq + 5*m->nv + m->nu + 31*m->nbody
    + 12*(m->ngeom+m->nsite) + 3*m->nflexvert + d->nefc + 25*d->ncon;
  double *o = space(n);
  *o++ = n; *o++ = d->time; *o++ = d->ncon; *o++ = d->nefc;
  for (int i=0; i<mjNWARNING; i++) *o++=d->warning[i].number;
#define TAKE(f, num) do { int k=(num); if(k) mju_copy(o, d->f, k); o+=k; } while (0)
  TAKE(qpos, m->nq);
  TAKE(qvel, m->nv);
  TAKE(qacc, m->nv);
  TAKE(qacc_warmstart, m->nv);
  TAKE(qfrc_applied, m->nv);
  TAKE(qfrc_bias, m->nv);
  TAKE(ctrl, m->nu);
  TAKE(xpos, 3*m->nbody);
  TAKE(xquat, 4*m->nbody);
  TAKE(xmat, 9*m->nbody);
  TAKE(xipos, 3*m->nbody);
  TAKE(cvel, 6*m->nbody);
  for (int i=0; i<m->nbody; i++,o+=6)
    mj_objectVelocity(m,d,mjOBJ_BODY,i,o,0);
  TAKE(geom_xpos, 3*m->ngeom);
  TAKE(geom_xmat, 9*m->ngeom);
  TAKE(site_xpos, 3*m->nsite);
  TAKE(site_xmat, 9*m->nsite);
  TAKE(flexvert_xpos, 3*m->nflexvert);
  TAKE(efc_force, d->nefc);
  for (int i=0; i<d->ncon; i++) {
    const mjContact *c=d->contact+i;
    *o++=c->geom[0]; *o++=c->geom[1]; *o++=c->flex[0]; *o++=c->flex[1];
    *o++=c->dim; *o++=c->efc_address; *o++=c->dist;
    mju_copy(o,c->pos,3); o+=3;
    mju_copy(o,c->frame,9); o+=9;
    mj_contactForce(m,d,i,o); o+=6;
  }
  if(o!=packet+n) abort();
  return packet;
}

API double *exam_applied(void) {return d->qfrc_applied;}
API int exam_state_size(int flags) {return mj_stateSize(m, flags);}
API double *exam_state(int flags) {
  double *o=space(mj_stateSize(m,flags));
  mj_getState(m,d,o,flags);
  return o;
}
API void exam_init(int flags, const double *values) {
  mj_resetData(m,d);
  mj_setState(m,d,values,flags);
  mj_forward(m,d);
}
static mjtNum closest[6];
API mjtNum* exam_closest(void) {return closest;}
API double exam_distance(int i,int j,double limit) {
  if (i<0 || i>=m->ngeom || j<0 || j>=m->ngeom) return NAN;
  return mj_geomDistance(m,d,i,j,limit,closest);
}
API double *exam_rotation(double a, double b, double c, double e) {
  static double mat[9];
  const double quat[]={a,b,c,e};
  mju_quat2Mat(mat,quat);
  return mat;
}
API double *exam_quat(double a,double b,double c,double e,double f,double g,
                      double h,double i,double j) {
  static double quat[4];
  const double mat[]={a,b,c,e,f,g,h,i,j};
  mju_mat2Quat(quat,mat);
  return quat;
}

API double *flex_vertices(void) {return d->flexvert_xpos;}

// Joint-space preview for the GUI's wrist jog. Never preview on the live
// physics data: an unreachable IK goal must leave all episode state intact.
static mjData *preview;
API void exam_release_preview(void) {
  if (preview) mj_deleteData(preview);
  preview = NULL;
}
API double *exam_pose(int body, const double *targets) {
  if (body <= 0 || body >= m->nbody) return NULL;
  if (!preview) preview=mj_makeData(m);
  if (!preview) return NULL;
  mju_copy(preview->qpos,d->qpos,m->nq);
  for(int i=0;i<m->nu;i++) {
    int j=m->actuator_trnid[2*i];
    if(m->actuator_trntype[i]!=mjTRN_JOINT || j<0 || j>=m->njnt ||
        (m->jnt_type[j]!=mjJNT_SLIDE && m->jnt_type[j]!=mjJNT_HINGE)) return NULL;
    preview->qpos[m->jnt_qposadr[j]]=targets[i];
  }
  mj_kinematics(m,preview);
  mj_comPos(m,preview);
  mj_jacBody(m,preview,jac,jac+3*m->nv,body);
  double *result=space(12+6*m->nu);
  mju_copy3(result,preview->xpos+3*body);
  mju_copy(result+3,preview->xmat+9*body,9);
  for(int a=0;a<6;a++)
    for(int i=0;i<m->nu;i++)
      result[12+a*m->nu+i]=jac[a*m->nv+m->jnt_dofadr[m->actuator_trnid[2*i]]];
  return result;
}
