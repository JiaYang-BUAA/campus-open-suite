/**
 * 通用共创资产世界空间水彩肌理着色器库（campus-cocreator-worldtex.js · v1.0）
 *
 * 为任意外部 Blender/GLB 共创包提供零 UV 依赖、零额外 DrawCall、fwidth 抗锯齿零闪烁的世界坐标程序化水彩肌理：
 *   - 'paving'      : 暖灰花岗岩/步行广场石材砖缝与柔和冷暖跳色
 *   - 'survey'      : 综合测绘体自动按法线/标高分流（硬质地坪砖缝 / 红砖或石板外墙+勒脚AO / 屋面分缝，自动避让绿色草带）
 *   - 'wall'        : 建筑外墙（自动识别红砖/灰石 + 0.34m 微像素水彩点缀 + 双层勒脚压暗）
 *   - 'site_facade' : 通用场地建筑/广场混合体
 *   - 'brick_warm'  : 0.28×0.56m 工字砌筑水彩红砖/陶土墙
 *   - 'roof'        : 屋面防水卷材/深灰板岩分缝与水彩晕染
 *   - 'cobblestone' : Voronoi 河卵石池底/卵石园路肌理
 *   - 'td_water'    : 清透浅碧浅水池与岸缘微浪条带
 */

export function applyCocreatorWorldTex(mat, mode) {
  if (!mat || !mode || mat.userData?._cocreatorWorldTex || mat.userData?._shaheV5WorldTex) return;
  mat.userData = mat.userData || {};
  mat.userData._cocreatorWorldTex = mode;
  mat.userData._shaheV5WorldTex = mode;
  // 阻止 campus-perf 静态合批把该材质替换为无纹理通用 VCol 材质，完整保留水彩砖石肌理！
  mat.userData._noVColBake = true;

  let colorSnippet = '';
  if (mode === 'paving') {
    colorSnippet = /* glsl */ `
    {
      vec2 _sp = vSv5WPos.xz;
      float _fw = max(length(fwidth(_sp)), 0.004);
      float _mFade = 1.0 - smoothstep(0.28, 1.15, _fw);
      if (_mFade > 0.01) {
        float _tFade = 1.0 - smoothstep(0.06, 0.34, _fw);
        float _wash = (_sv5N2(_sp * 0.22 + vec2(3.1, 7.4)) - 0.5) * 0.075 + (_sv5N2(_sp * 1.35) - 0.5) * 0.042;
        float _tileMod = 0.0;
        vec3 _bTint = vec3(1.0);
        if (_tFade > 0.01) {
          float _ry = floor(_sp.y / 0.62);
          float _sx = _sp.x / 0.92 + mod(_ry, 2.0) * 0.5;
          vec2 _cid = vec2(floor(_sx), _ry);
          vec2 _tf = fract(vec2(_sx, _sp.y / 0.62));
          float _gx = smoothstep(0.0, 0.048, min(_tf.x, 1.0 - _tf.x));
          float _gy = smoothstep(0.0, 0.062, min(_tf.y, 1.0 - _tf.y));
          float _joint = 1.0 - _gx * _gy;
          float _bv = _sv5H2(_cid) - 0.5;
          _tileMod = (_bv * 0.095 - _joint * 0.095) * _tFade;
          _bTint = mix(vec3(1.0), mix(vec3(0.982, 0.990, 1.014), vec3(1.020, 1.008, 0.980), _sv5H2(_cid + vec2(17.3, 9.1))), _tFade * 0.85);
        }
        diffuseColor.rgb *= clamp(1.0 + _wash * _mFade + _tileMod, 0.78, 1.18) * _bTint;
      }
    }`;
  } else if (mode === 'survey') {
    colorSnippet = /* glsl */ `
    {
      vec3 _wn = normalize(vSv5WNorm);
      float _up = smoothstep(0.68, 0.88, _wn.y);
      float _isGnd = _up * (1.0 - smoothstep(1.35, 2.25, vSv5WPos.y));
      float _isRoof = _up * smoothstep(1.35, 2.25, vSv5WPos.y);
      float _isWall = 1.0 - smoothstep(0.42, 0.72, abs(_wn.y));
      if (_isGnd > 0.05) {
        float _isVegGnd = smoothstep(0.03, 0.085, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
        float _hardGnd = _isGnd * (1.0 - _isVegGnd);
        if (_hardGnd > 0.02) {
          vec2 _sp = vSv5WPos.xz;
          float _fw = max(length(fwidth(_sp)), 0.004);
          float _mFade = 1.0 - smoothstep(0.28, 1.15, _fw);
          vec3 _warmLift = mix(vec3(1.0), vec3(1.045, 1.032, 0.992), _hardGnd * 0.65);
          if (_mFade > 0.01) {
            float _tFade = 1.0 - smoothstep(0.06, 0.34, _fw);
            float _wash = (_sv5N2(_sp * 0.19 + vec2(5.7, -4.3)) - 0.5) * 0.070 + (_sv5N2(_sp * 1.20) - 0.5) * 0.038;
            float _tileMod = 0.0;
            vec3 _bTint = vec3(1.0);
            if (_tFade > 0.01) {
              float _ry = floor(_sp.y / 0.68);
              float _sx = _sp.x / 0.98 + mod(_ry, 2.0) * 0.5;
              vec2 _cid = vec2(floor(_sx), _ry);
              vec2 _tf = fract(vec2(_sx, _sp.y / 0.68));
              float _joint = 1.0 - smoothstep(0.0, 0.046, min(_tf.x, 1.0 - _tf.x)) * smoothstep(0.0, 0.058, min(_tf.y, 1.0 - _tf.y));
              float _bv = _sv5H2(_cid) - 0.5;
              _tileMod = (_bv * 0.095 - _joint * 0.095) * _tFade;
              _bTint = mix(vec3(1.0), mix(vec3(0.984, 0.992, 1.012), vec3(1.018, 1.006, 0.982), _sv5H2(_cid + vec2(11.7, 23.4))), _tFade * 0.85);
            }
            diffuseColor.rgb *= mix(vec3(1.0), _warmLift * clamp(1.0 + _wash * _mFade + _tileMod, 0.78, 1.18) * _bTint, _hardGnd);
          } else {
            diffuseColor.rgb *= _warmLift;
          }
        }
      } else if (_isWall > 0.05) {
        vec2 _wp = abs(_wn.x) > abs(_wn.z) ? vSv5WPos.zy : vSv5WPos.xy;
        float _fw = max(length(fwidth(_wp)), 0.004);
        float _mFade = 1.0 - smoothstep(0.26, 1.12, _fw);
        if (_mFade > 0.01) {
          float _tFade = 1.0 - smoothstep(0.045, 0.30, _fw);
          float _pFade = 1.0 - smoothstep(0.030, 0.16, _fw);
          float _wash = (_sv5N2(_wp * 0.28 + vec2(2.3, 8.9)) - 0.5) * 0.068 + (_sv5N2(_wp * 1.40) - 0.5) * 0.038;
          float _gndPlinth = (1.0 - smoothstep(0.0, 1.35, vSv5WPos.y)) * step(-0.55, vSv5WPos.y);
          float _sunkPlinth = (1.0 - smoothstep(-3.35, -2.05, vSv5WPos.y)) * (1.0 - step(-0.55, vSv5WPos.y));
          float _plinthAO = 1.0 - max(_gndPlinth, _sunkPlinth) * 0.085;
          float _isRedBrick = smoothstep(0.08, 0.20, diffuseColor.r - diffuseColor.g) * smoothstep(0.12, 0.26, diffuseColor.r - diffuseColor.b) * smoothstep(0.16, 0.28, diffuseColor.r);
          float _tileMod = 0.0;
          vec3 _wTint = vec3(1.0);
          if (_tFade > 0.01) {
            vec2 _mpId = floor(_wp / 0.34);
            float _mpR = _sv5H2(_mpId + vec2(41.7, 13.9));
            float _mpChip = (step(0.945, _mpR) * 0.055 - step(_mpR, 0.045) * 0.055) * _pFade;
            if (_isRedBrick > 0.35) {
              float _br = floor(_wp.y / 0.28);
              float _bx = _wp.x / 0.56 + mod(_br, 2.0) * 0.5;
              vec2 _bcid = vec2(floor(_bx), _br);
              vec2 _bf = fract(vec2(_bx, _wp.y / 0.28));
              float _bJoint = 1.0 - smoothstep(0.0, 0.062, min(_bf.x, 1.0 - _bf.x)) * smoothstep(0.0, 0.082, min(_bf.y, 1.0 - _bf.y));
              float _bbv = _sv5H2(_bcid) - 0.5;
              _tileMod = (_bbv * 0.125 - _bJoint * 0.115 + _mpChip * 0.7) * _tFade;
              _wTint = mix(vec3(1.0), mix(vec3(0.955, 0.965, 1.020), vec3(1.045, 1.012, 0.960), _sv5H2(_bcid + vec2(7.3, 19.1))), _tFade * 0.85);
            } else {
              float _row = floor(_wp.y / 0.92);
              float _px = _wp.x / 1.48 + mod(_row, 2.0) * 0.35;
              vec2 _cid = vec2(floor(_px), _row);
              vec2 _pf = fract(vec2(_px, _wp.y / 0.92));
              float _joint = 1.0 - smoothstep(0.0, 0.038, min(_pf.x, 1.0 - _pf.x)) * smoothstep(0.0, 0.046, min(_pf.y, 1.0 - _pf.y));
              float _fl = fract(vSv5WPos.y / 3.60);
              float _floorBand = (1.0 - smoothstep(0.0, 0.036, min(_fl, 1.0 - _fl))) * 0.068;
              float _bv = _sv5H2(_cid) - 0.5;
              _tileMod = (_bv * 0.082 - _joint * 0.074 - _floorBand + _mpChip) * _tFade;
              _wTint = mix(vec3(1.0), mix(vec3(0.982, 0.992, 1.016), vec3(1.020, 1.008, 0.980), _sv5H2(_cid + vec2(31.1, 7.7))), _tFade * 0.82);
            }
          }
          diffuseColor.rgb *= mix(vec3(1.0), clamp((1.0 + _wash * _mFade + _tileMod) * _plinthAO, 0.78, 1.16) * _wTint, _isWall);
        }
      } else if (_isRoof > 0.05) {
        vec2 _rp = vSv5WPos.xz;
        float _fw = max(length(fwidth(_rp)), 0.004);
        float _rFade = 1.0 - smoothstep(0.18, 0.72, _fw);
        if (_rFade > 0.01) {
          vec2 _rf = fract(_rp / 4.6);
          float _rJoint = 1.0 - smoothstep(0.0, 0.022, min(_rf.x, 1.0 - _rf.x)) * smoothstep(0.0, 0.022, min(_rf.y, 1.0 - _rf.y));
          float _rWash = (_sv5N2(_rp * 0.14 + vec2(-6.1, 4.2)) - 0.5) * 0.065;
          diffuseColor.rgb *= mix(1.0, clamp(1.0 + (_rWash - _rJoint * 0.055) * _rFade, 0.86, 1.12), _isRoof);
        }
      }
    }`;
  } else if (mode === 'wall') {
    colorSnippet = /* glsl */ `
    {
      vec3 _wn = normalize(vSv5WNorm);
      vec2 _wp = abs(_wn.y) > 0.72 ? vSv5WPos.xz : (abs(_wn.x) > abs(_wn.z) ? vSv5WPos.zy : vSv5WPos.xy);
      float _fw = max(length(fwidth(_wp)), 0.004);
      float _mFade = 1.0 - smoothstep(0.26, 1.12, _fw);
      if (_mFade > 0.01) {
        float _tFade = 1.0 - smoothstep(0.045, 0.30, _fw);
        float _pFade = 1.0 - smoothstep(0.030, 0.16, _fw);
        float _wash = (_sv5N2(_wp * 0.28 + vec2(4.7, -3.1)) - 0.5) * 0.072 + (_sv5N2(_wp * 1.45) - 0.5) * 0.040;
        float _vertW = 1.0 - smoothstep(0.45, 0.75, abs(_wn.y));
        float _gndPlinth = (1.0 - smoothstep(0.0, 1.35, vSv5WPos.y)) * step(-0.55, vSv5WPos.y);
        float _sunkPlinth = (1.0 - smoothstep(-3.35, -2.05, vSv5WPos.y)) * (1.0 - step(-0.55, vSv5WPos.y));
        float _plinthAO = 1.0 - max(_gndPlinth, _sunkPlinth) * 0.082 * _vertW;
        float _isRedBrick = smoothstep(0.08, 0.20, diffuseColor.r - diffuseColor.g) * smoothstep(0.12, 0.26, diffuseColor.r - diffuseColor.b) * smoothstep(0.16, 0.28, diffuseColor.r) * _vertW;
        float _tileMod = 0.0;
        vec3 _wTint = vec3(1.0);
        if (_tFade > 0.01) {
          vec2 _mpId = floor(_wp / 0.34);
          float _mpR = _sv5H2(_mpId + vec2(27.3, 19.1));
          float _mpChip = (step(0.945, _mpR) * 0.055 - step(_mpR, 0.045) * 0.055) * _pFade;
          if (_isRedBrick > 0.35) {
            float _br = floor(_wp.y / 0.28);
            float _bx = _wp.x / 0.56 + mod(_br, 2.0) * 0.5;
            vec2 _bcid = vec2(floor(_bx), _br);
            vec2 _bf = fract(vec2(_bx, _wp.y / 0.28));
            float _bJoint = 1.0 - smoothstep(0.0, 0.062, min(_bf.x, 1.0 - _bf.x)) * smoothstep(0.0, 0.082, min(_bf.y, 1.0 - _bf.y));
            float _bbv = _sv5H2(_bcid) - 0.5;
            _tileMod = (_bbv * 0.125 - _bJoint * 0.115 + _mpChip * 0.7) * _tFade;
            _wTint = mix(vec3(1.0), mix(vec3(0.955, 0.965, 1.020), vec3(1.045, 1.012, 0.960), _sv5H2(_bcid + vec2(11.1, 29.7))), _tFade * 0.85);
          } else {
            float _row = floor(_wp.y / 0.90);
            float _px = _wp.x / 1.40 + mod(_row, 2.0) * 0.35;
            vec2 _cid = vec2(floor(_px), _row);
            vec2 _pf = fract(vec2(_px, _wp.y / 0.90));
            float _joint = 1.0 - smoothstep(0.0, 0.038, min(_pf.x, 1.0 - _pf.x)) * smoothstep(0.0, 0.046, min(_pf.y, 1.0 - _pf.y));
            float _fl = fract(vSv5WPos.y / 3.60);
            float _floorBand = (1.0 - smoothstep(0.0, 0.036, min(_fl, 1.0 - _fl))) * 0.068 * _vertW;
            float _bv = _sv5H2(_cid) - 0.5;
            _tileMod = (_bv * 0.084 - _joint * 0.076 - _floorBand + _mpChip) * _tFade;
            _wTint = mix(vec3(1.0), mix(vec3(0.982, 0.992, 1.016), vec3(1.020, 1.008, 0.980), _sv5H2(_cid + vec2(19.3, 13.7))), _tFade * 0.82);
          }
        }
        diffuseColor.rgb *= clamp((1.0 + _wash * _mFade + _tileMod) * _plinthAO, 0.78, 1.16) * _wTint;
      }
    }`;
  } else if (mode === 'site_facade') {
    colorSnippet = /* glsl */ `
    {
      vec3 _wn = normalize(vSv5WNorm);
      float _up = smoothstep(0.68, 0.88, _wn.y);
      float _isGnd = _up * (1.0 - smoothstep(1.35, 2.25, vSv5WPos.y));
      float _isWall = 1.0 - smoothstep(0.45, 0.74, abs(_wn.y));
      float _lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      float _isGreenVeg = smoothstep(0.04, 0.10, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
      if (_isGnd > 0.05) {
        float _gMask = _isGnd * (1.0 - _isGreenVeg) * smoothstep(0.22, 0.30, _lum);
        if (_gMask > 0.05) {
          vec2 _sp = vSv5WPos.xz;
          float _fw = max(length(fwidth(_sp)), 0.004);
          float _mFade = 1.0 - smoothstep(0.28, 1.15, _fw);
          if (_mFade > 0.01) {
            float _tFade = 1.0 - smoothstep(0.06, 0.34, _fw);
            float _wash = (_sv5N2(_sp * 0.21 + vec2(4.1, -6.3)) - 0.5) * 0.068 + (_sv5N2(_sp * 1.25) - 0.5) * 0.036;
            float _tileMod = 0.0;
            vec3 _bTint = vec3(1.0);
            if (_tFade > 0.01) {
              float _ry = floor(_sp.y / 0.66);
              float _sx = _sp.x / 0.96 + mod(_ry, 2.0) * 0.5;
              vec2 _cid = vec2(floor(_sx), _ry);
              vec2 _tf = fract(vec2(_sx, _sp.y / 0.66));
              float _joint = 1.0 - smoothstep(0.0, 0.046, min(_tf.x, 1.0 - _tf.x)) * smoothstep(0.0, 0.058, min(_tf.y, 1.0 - _tf.y));
              float _bv = _sv5H2(_cid) - 0.5;
              _tileMod = (_bv * 0.090 - _joint * 0.092) * _tFade;
              _bTint = mix(vec3(1.0), mix(vec3(0.984, 0.992, 1.012), vec3(1.018, 1.006, 0.982), _sv5H2(_cid + vec2(15.3, 8.7))), _tFade * 0.80);
            }
            diffuseColor.rgb *= mix(vec3(1.0), clamp(1.0 + _wash * _mFade + _tileMod, 0.80, 1.16) * _bTint, _gMask);
          }
        }
      } else {
        float _mask = _isWall * (1.0 - _isGreenVeg) * smoothstep(0.07, 0.16, _lum);
        if (_mask > 0.05) {
          vec2 _wp = abs(_wn.x) > abs(_wn.z) ? vSv5WPos.zy : vSv5WPos.xy;
          float _fw = max(length(fwidth(_wp)), 0.004);
          float _mFade = 1.0 - smoothstep(0.26, 1.10, _fw);
          if (_mFade > 0.01) {
            float _tFade = 1.0 - smoothstep(0.045, 0.28, _fw);
            float _pFade = 1.0 - smoothstep(0.030, 0.16, _fw);
            float _wash = (_sv5N2(_wp * 0.30 + vec2(6.1, -5.3)) - 0.5) * 0.068 + (_sv5N2(_wp * 1.42) - 0.5) * 0.036;
            float _gndPlinth = (1.0 - smoothstep(0.0, 1.30, vSv5WPos.y)) * step(-0.55, vSv5WPos.y);
            float _sunkPlinth = (1.0 - smoothstep(-3.35, -2.05, vSv5WPos.y)) * (1.0 - step(-0.55, vSv5WPos.y));
            float _plinthAO = 1.0 - max(_gndPlinth, _sunkPlinth) * 0.078;
            float _isRedBrick = smoothstep(0.08, 0.20, diffuseColor.r - diffuseColor.g) * smoothstep(0.12, 0.26, diffuseColor.r - diffuseColor.b) * smoothstep(0.16, 0.28, diffuseColor.r);
            float _tileMod = 0.0;
            vec3 _wTint = vec3(1.0);
            if (_tFade > 0.01) {
              vec2 _mpId = floor(_wp / 0.34);
              float _mpR = _sv5H2(_mpId + vec2(37.1, 11.3));
              float _mpChip = (step(0.945, _mpR) * 0.052 - step(_mpR, 0.045) * 0.052) * _pFade;
              if (_isRedBrick > 0.35) {
                float _br = floor(_wp.y / 0.28);
                float _bx = _wp.x / 0.56 + mod(_br, 2.0) * 0.5;
                vec2 _bcid = vec2(floor(_bx), _br);
                vec2 _bf = fract(vec2(_bx, _wp.y / 0.28));
                float _bJoint = 1.0 - smoothstep(0.0, 0.062, min(_bf.x, 1.0 - _bf.x)) * smoothstep(0.0, 0.082, min(_bf.y, 1.0 - _bf.y));
                float _bbv = _sv5H2(_bcid) - 0.5;
                _tileMod = (_bbv * 0.120 - _bJoint * 0.110 + _mpChip * 0.7) * _tFade;
                _wTint = mix(vec3(1.0), mix(vec3(0.958, 0.968, 1.018), vec3(1.042, 1.010, 0.962), _sv5H2(_bcid + vec2(9.7, 23.3))), _tFade * 0.82);
              } else {
                float _row = floor(_wp.y / 0.90);
                float _px = _wp.x / 1.42 + mod(_row, 2.0) * 0.35;
                vec2 _cid = vec2(floor(_px), _row);
                vec2 _pf = fract(vec2(_px, _wp.y / 0.90));
                float _joint = 1.0 - smoothstep(0.0, 0.036, min(_pf.x, 1.0 - _pf.x)) * smoothstep(0.0, 0.044, min(_pf.y, 1.0 - _pf.y));
                float _fl = fract(vSv5WPos.y / 3.60);
                float _floorBand = (1.0 - smoothstep(0.0, 0.035, min(_fl, 1.0 - _fl))) * 0.062;
                float _bv = _sv5H2(_cid) - 0.5;
                _tileMod = (_bv * 0.076 - _joint * 0.068 - _floorBand + _mpChip) * _tFade;
                _wTint = mix(vec3(1.0), mix(vec3(0.984, 0.992, 1.014), vec3(1.018, 1.006, 0.982), _sv5H2(_cid + vec2(17.9, 5.3))), _tFade * 0.78);
              }
            }
            diffuseColor.rgb *= mix(vec3(1.0), clamp((1.0 + _wash * _mFade + _tileMod) * _plinthAO, 0.78, 1.15) * _wTint, _mask);
          }
        }
      }
    }`;
  } else if (mode === 'brick_warm') {
    colorSnippet = /* glsl */ `
    {
      vec3 _wn = normalize(vSv5WNorm);
      vec2 _wp = abs(_wn.y) > 0.72 ? vSv5WPos.xz : (abs(_wn.x) > abs(_wn.z) ? vSv5WPos.zy : vSv5WPos.xy);
      float _fw = max(length(fwidth(_wp)), 0.004);
      float _tFade = 1.0 - smoothstep(0.04, 0.24, _fw);
      if (_tFade > 0.01) {
        float _row = floor(_wp.y / 0.28);
        float _px = _wp.x / 0.56 + mod(_row, 2.0) * 0.5;
        vec2 _cid = vec2(floor(_px), _row);
        vec2 _pf = fract(vec2(_px, _wp.y / 0.28));
        float _joint = 1.0 - smoothstep(0.0, 0.06, min(_pf.x, 1.0 - _pf.x)) * smoothstep(0.0, 0.08, min(_pf.y, 1.0 - _pf.y));
        float _bv = _sv5H2(_cid) - 0.5;
        float _wash = (_sv5N2(_wp * 0.45) - 0.5) * 0.068;
        vec3 _bt = mix(vec3(0.96, 0.97, 1.02), vec3(1.04, 1.01, 0.96), _sv5H2(_cid + vec2(13.1, 7.9)));
        diffuseColor.rgb *= clamp(1.0 + (_wash + _bv * 0.125 - _joint * 0.110) * _tFade, 0.76, 1.18) * mix(vec3(1.0), _bt, _tFade * 0.82);
      }
    }`;
  } else if (mode === 'roof') {
    colorSnippet = /* glsl */ `
    {
      vec2 _rp = vSv5WPos.xz;
      float _fw = max(length(fwidth(_rp)), 0.004);
      float _rFade = 1.0 - smoothstep(0.18, 0.72, _fw);
      if (_rFade > 0.01) {
        vec2 _rf = fract(_rp / 4.6);
        float _rJoint = 1.0 - smoothstep(0.0, 0.022, min(_rf.x, 1.0 - _rf.x)) * smoothstep(0.0, 0.022, min(_rf.y, 1.0 - _rf.y));
        float _rWash = (_sv5N2(_rp * 0.14 + vec2(-6.1, 4.2)) - 0.5) * 0.068;
        diffuseColor.rgb *= clamp(1.0 + (_rWash - _rJoint * 0.055) * _rFade, 0.85, 1.12);
      }
    }`;
  } else if (mode === 'cobblestone') {
    colorSnippet = /* glsl */ `
    {
      vec2 _cp = vSv5WPos.xz;
      float _fw = max(length(fwidth(_cp)), 0.004);
      float _mFade = 1.0 - smoothstep(0.28, 1.15, _fw);
      float _wash = (_sv5N2(_cp * 0.18 + vec2(4.1, -3.7)) - 0.5) * 0.11 + (_sv5N2(_cp * 0.95) - 0.5) * 0.055;
      if (_mFade > 0.01) {
        float _pFade = 1.0 - smoothstep(0.045, 0.38, _fw);
        vec2 _g = _cp / 0.28;
        vec2 _gi = floor(_g);
        vec2 _gf = fract(_g);
        float _d1 = 8.0;
        float _d2 = 8.0;
        vec2 _bestId = _gi;
        for (int _oy = -1; _oy <= 1; _oy++) {
          for (int _ox = -1; _ox <= 1; _ox++) {
            vec2 _nb = vec2(float(_ox), float(_oy));
            vec2 _cid = _gi + _nb;
            vec2 _jit = vec2(
              _sv5H2(_cid + vec2(1.7, 9.2)),
              _sv5H2(_cid + vec2(8.3, 2.8))
            ) * 0.68 + 0.16;
            vec2 _diff = _nb + _jit - _gf;
            float _d = dot(_diff, _diff);
            if (_d < _d1) {
              _d2 = _d1;
              _d1 = _d;
              _bestId = _cid;
            } else if (_d < _d2) {
              _d2 = _d;
            }
          }
        }
        float _edge = sqrt(_d2) - sqrt(_d1);
        float _mortar = 1.0 - smoothstep(0.045, 0.20, _edge);
        float _dome = clamp(1.0 - _d1 * 1.18, 0.0, 1.0);
        float _rv = _sv5H2(_bestId + vec2(19.4, 7.1));
        float _rv2 = _sv5H2(_bestId + vec2(3.3, 27.9));
        vec3 _stoneCol = mix(
          mix(vec3(0.71, 0.66, 0.58), vec3(0.96, 0.91, 0.82), _rv),
          vec3(0.62, 0.65, 0.68),
          smoothstep(0.68, 0.95, _rv2) * 0.62
        );
        vec3 _mortarCol = vec3(0.39, 0.36, 0.31);
        vec3 _pebble = mix(_stoneCol * (0.88 + _dome * 0.22), _mortarCol, _mortar * 0.78);
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 + _wash), _pebble * (1.0 + _wash * 0.85), _pFade * 0.94 + _mFade * 0.06);
      } else {
        diffuseColor.rgb *= clamp(1.0 + _wash, 0.85, 1.15);
      }
    }`;
  } else if (mode === 'td_water') {
    colorSnippet = /* glsl */ `
    {
      vec2 _wp = vSv5WPos.xz;
      float _fw = max(length(fwidth(_wp)), 0.004);
      float _wFade = 1.0 - smoothstep(0.18, 0.85, _fw);
      float _band = (_sv5N2(_wp * vec2(0.85, 0.42) + vec2(1.3, 5.1)) - 0.5) * 0.14
                  + (_sv5N2(_wp * vec2(2.1, 1.4)) - 0.5) * 0.08;
      float _rimZ = min(abs(_wp.y - 113.14), abs(121.19 - _wp.y));
      float _foam = (1.0 - smoothstep(0.0, 0.42, _rimZ)) * 0.24;
      vec3 _tint = mix(vec3(0.92, 0.98, 1.04), vec3(1.10, 1.12, 1.08), clamp(0.5 + _band * 2.2, 0.0, 1.0));
      diffuseColor.rgb = mix(diffuseColor.rgb * _tint, vec3(0.86, 0.95, 0.98), _foam * _wFade);
    }`;
  } else {
    return;
  }

  const prev = mat.onBeforeCompile;
  const cacheTag = `cocreator_wtex_${mode}_v1`;
  mat.customProgramCacheKey = () => cacheTag;
  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prev === 'function') prev.call(mat, shader, renderer);
    if (!shader.vertexShader.includes('vSv5WPos')) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSv5WPos;\nvarying vec3 vSv5WNorm;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          {
            vec4 _sv5Wp = vec4( transformed, 1.0 );
            vec3 _sv5Wn = objectNormal;
            #ifdef USE_INSTANCING
              _sv5Wp = instanceMatrix * _sv5Wp;
              _sv5Wn = mat3( instanceMatrix ) * _sv5Wn;
            #endif
            _sv5Wp = modelMatrix * _sv5Wp;
            vSv5WPos = _sv5Wp.xyz;
            vSv5WNorm = normalize( mat3( modelMatrix ) * _sv5Wn );
          }`
        );
    }
    if (!shader.fragmentShader.includes('vSv5WPos')) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vSv5WPos;
          varying vec3 vSv5WNorm;
          float _sv5H2(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
          }
          float _sv5N2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(_sv5H2(i), _sv5H2(i + vec2(1.0, 0.0)), u.x),
              mix(_sv5H2(i + vec2(0.0, 1.0)), _sv5H2(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }`
        )
        .replace('#include <color_fragment>', `#include <color_fragment>\n${colorSnippet}`);
    }
  };
  mat.needsUpdate = true;
}
